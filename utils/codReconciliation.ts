import * as XLSX from 'xlsx';
import {
  CodCarrierPresetId,
  CodSettlementBatch,
  CodSheetAmountMode,
  CodSheetColumnProfile,
  Order,
  Settings
} from '../types';
import { calculateOrderProfitLoss, getCompanySpecificFees } from './financials';
import { getEffectivePrepaidShippingPoints } from './shippingPointsWallet';
import { CARRIER_PRESETS, detectCarrierFromHeadersAndFilename } from './codCarrierPresets';
import {
  isCarrierOnlinePaymentMethod,
  isCustomerReturnPickupType,
  isExchangeDeliveryType,
  isExchangedAndReturnedStatusText,
  isExchangedStatusText,
  isPickAndChooseDeliveryType,
  unwrapBostaDeliveryType
} from './shippingStatus';
import { translateBostaExceptionReason } from './trackingHelpers';

// Brand Family normalization merges ONLY spelling/orthography variants of the exact same brand (NO merging of distinct brands like "وان تولز" vs "إن تولز")
export const getBrandFamilyMeta = (name?: string): { key: string; label: string } => {
  const raw = (name || '').trim();
  if (!raw) return { key: '', label: '' };
  const norm = raw
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();
  const stripped = norm
    .replace(/\s*(للعدد والادوات|للعدد|للعده|للعد|والادوات|ستور|store)\s*$/g, '')
    .trim();
  if (stripped.includes('وان تولز') || stripped.includes('onetoolz') || stripped.includes('one toolz')) {
    return { key: 'وان تولز', label: 'وان تولز' };
  }
  if (stripped === 'ان تولز' || stripped.startsWith('ان تولز ')) {
    return { key: 'ان تولز', label: 'إن تولز' };
  }
  const displayLabel =
    raw.replace(/\s*(للعدد والادوات|للعدد|للعده|للعد|والادوات)\s*$/g, '').trim() || raw;
  return { key: stripped || norm, label: displayLabel };
};

export type UploadedSheetRole =
  | 'bosta_orders'
  | 'cash_cycles'
  | 'transactions'
  | 'compensations'
  | 'pickup_requests'
  | 'bosta_credits'
  | 'warehouse_orders'
  | 'bank_statement';

export interface UploadedSheetFile {
  id: string;
  fileName: string;
  role: UploadedSheetRole;
  carrierName?: string;
  presetId?: CodCarrierPresetId;
  sheetNames: string[];
  headers: string[];
  rows: Array<{
    sheetName: string;
    rowIndex: number;
    raw: Record<string, unknown>;
  }>;
  attachmentDataUrl?: string;
  attachmentMimeType?: string;
  uploadedAt: string;
}

export interface ColumnMappingConfig {
  amountMode: CodSheetAmountMode;
  trackingCol: string;
  netAmountCol: string;
  grossAmountCol: string;
  feesAmountCol: string;
  codFeeCol: string;
  statusCol: string;
  phoneCol: string;
  dateCol: string;
  paymentStatusCol?: string;
  cashoutIdCol?: string;
  deliveredAtCol?: string;
  businessRefCol?: string;
}

export interface OrderCodExpectation {
  order: Order;
  isPrepaidOrPos: boolean;
  isAlreadySettled: boolean;
  settledBatchNumber?: string;
  expectedGrossCod: number;
  expectedCarrierFees: number;
  expectedCarrierBankNet: number;
  prepaidShippingPointsUsed: number;
  expectedMerchantFees: number;
  expectedNetPayout: number;
  orderDateMs: number;
  daysElapsed: number;
}

export type SheetRowCategory =
  | 'matched_ready'
  | 'collected_untransferred'
  | 'not_collected_customer'
  | 'in_transit_sheet'
  | 'short_paid'
  | 'over_paid'
  | 'duplicate'
  | 'not_found';

export interface SheetRowFeeBreakdown {
  shippingFees: number;
  insuranceFees: number;
  vat: number;
  openingPackageFees: number;
  otherFees: number;
  discountsAndCredits: number;
  flexShipAmount: number;
  flexShipFees?: number;
  pointsCreditsUsed?: number;
  onlinePaymentAmount?: number;
  depositAmount?: number;
  onlinePaymentFees?: number;
}

export type WarehouseReturnStatus =
  | 'returned_to_merchant_confirmed'
  | 'still_at_bosta_hub'
  | 'no_return_proof'
  | 'returned_stock_not_restored'
  | 'canceled_before_pickup';

export interface SheetAuditRow {
  id: string;
  fileName: string;
  fileRole: UploadedSheetRole;
  carrierName?: string;
  sheetName: string;
  rowIndex: number;
  trackingKey: string;
  businessRefKey?: string;
  phoneRaw: string;
  customerName?: string;
  brandName?: string;
  pickupCity?: string;
  dropoffCity?: string;
  dropoffAddress?: string;
  packageDescription?: string;
  sheetType?: string;
  oldType?: string;
  isExchangeShipment?: boolean;
  isCustomerReturnPickup?: boolean;
  onlinePaymentAmount?: number;
  depositAmount?: number;
  carrierPaymentMethod?: string;
  isCarrierOnlinePayment?: boolean;
  pointsCreditsUsed?: number;
  codFeeDifferenceDeducted?: number;
  pointsUsageMode?: 'full_points' | 'partial_points_cod_diff';
  currentHub?: string;
  exceptionReason?: string;
  attemptsCount?: number;
  returnAttemptsCount?: number;
  awbPrinted?: string;
  whatsappStatus?: string;
  notes?: string;
  expectedPickupDate?: string;
  expectedDeliveryDate?: string;
  scheduledAt?: string;
  onHoldTrials?: number;
  deliveryDelayDays?: number;
  warehouseReturnStatus?: WarehouseReturnStatus;
  warehouseReturnNote?: string;
  wrongReturnWarehouseNote?: string;
  hasFlexShip?: boolean;
  flexShipPaid?: boolean;
  flexShipValue?: number;
  sheetStatus: string;
  sheetPaymentStatus?: string;
  sheetCashoutId?: string;
  sheetDeliveredAt?: string;
  sheetPaidAt?: string;
  payoutLagDays?: number;
  sheetDate?: string;
  sheetGrossAmount: number;
  sheetFeesAmount: number;
  sheetNetPayout: number;
  feeBreakdown?: SheetRowFeeBreakdown;
  matchedOrder: Order | null;
  matchedBy?: 'waybill' | 'order_number' | 'phone_amount' | 'phone_date' | 'cross_sheet';
  suggestedOrderMatch?: {
    orderId: string;
    orderNumber: string;
    customerName: string;
    phone: string;
    date: string;
    expectedGrossCod: number;
    reason: string;
    confidence: 'high' | 'medium';
  };
  expectation: OrderCodExpectation | null;
  category: SheetRowCategory;
  netVariance: number;
  grossVariance: number;
  feesVariance: number;
  moneyStatusLabel: string;
  reasonSummary: string;
  hasGeneralUnlinkedTransaction?: boolean;
}

export interface ResolvedSheetFlexShipFields {
  hasExplicitSheetSignal: boolean;
  enableFlexShip: boolean;
  flexShipFee: number;
  flexShipCompanyFee: number;
  flexShipFeePaidByCustomer: boolean;
}

const parseFlexBoolCell = (val: unknown): boolean | undefined => {
  if (typeof val === 'boolean') return val;
  const s = String(val ?? '').trim().toUpperCase();
  if (!s || s === 'N/A' || s === '-' || s === 'NULL' || s === 'UNDEFINED') return undefined;
  if (['TRUE', 'YES', '1', 'نعم', 'PAID', 'COLLECTED', 'مدفوع', 'مدفوعة'].includes(s)) return true;
  if (['FALSE', 'NO', '0', 'لا', 'NOT PAID', 'UNPAID', 'غير مدفوع', 'غير مدفوعة'].includes(s)) return false;
  return undefined;
};

export const resolveSheetFlexShipOrderFields = (
  sheetRow: Pick<SheetAuditRow, 'hasFlexShip' | 'flexShipPaid' | 'flexShipValue' | 'feeBreakdown' | 'carrierName'>,
  settings?: Settings,
  existingOrder?: Partial<Order> | null
): ResolvedSheetFlexShipFields => {
  const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
  const carrierName = existingOrder?.shippingCompany || sheetRow.carrierName || 'بوسطة';
  const compFees = getCompanySpecificFees(settings, carrierName);
  const useCustom = compFees?.useCustomFees ?? false;

  const sheetFlexValue = Math.max(0, Number(sheetRow.flexShipValue) || 0);
  const sheetFlexAmount = Math.max(0, Math.abs(Number(sheetRow.feeBreakdown?.flexShipAmount) || 0));
  const sheetFlexCompanyFees = Math.max(0, Number(sheetRow.feeBreakdown?.flexShipFees) || 0);

  const hasExplicitSheetSignal =
    sheetRow.hasFlexShip !== undefined ||
    sheetRow.flexShipPaid !== undefined ||
    sheetFlexValue > 0 ||
    sheetFlexAmount > 0 ||
    sheetFlexCompanyFees > 0;

  const enableFlexShip =
    sheetRow.hasFlexShip === true ||
    sheetRow.flexShipPaid === true ||
    sheetFlexValue > 0 ||
    sheetFlexAmount > 0 ||
    sheetFlexCompanyFees > 0
      ? true
      : sheetRow.hasFlexShip === false
      ? false
      : Boolean(existingOrder?.enableFlexShip);

  const flexShipFeePaidByCustomer = !enableFlexShip
    ? false
    : sheetRow.flexShipPaid !== undefined
    ? Boolean(sheetRow.flexShipPaid)
    : sheetFlexAmount > 0
    ? true
    : Boolean(existingOrder?.flexShipFeePaidByCustomer);

  const defaultFee = useCustom
    ? (compFees?.flexShipFee ?? 0)
    : (settings?.enableGlobalFinancials
        ? (settings?.flexShipFee ?? 0)
        : (settings?.bostaConfig?.bostaFlexShipAmount ?? settings?.flexShipFee ?? 0));
  const defaultCompanyFee = useCustom
    ? (compFees?.flexShipCompanyFee ?? 0)
    : (settings?.flexShipCompanyFee ?? 0);

  const flexShipFee = enableFlexShip
    ? r2(sheetFlexValue || sheetFlexAmount || Number(existingOrder?.flexShipFee) || defaultFee || 0)
    : 0;

  const flexShipCompanyFee = enableFlexShip
    ? r2(sheetFlexCompanyFees || Number(existingOrder?.flexShipCompanyFee) || defaultCompanyFee || 0)
    : 0;

  return {
    hasExplicitSheetSignal,
    enableFlexShip,
    flexShipFee,
    flexShipCompanyFee,
    flexShipFeePaidByCustomer
  };
};

export interface MissingOrderAlert {
  id: string;
  order: Order;
  category: 'uncollected_delivered' | 'in_transit_overdue';
  expectation: OrderCodExpectation;
  daysElapsed: number;
  trackingDisplay: string;
  reasonSummary: string;
}

export interface TransactionCashoutEntry {
  id: string;
  fileName: string;
  rowIndex: number;
  cashoutId: string;
  date: string;
  cashoutAmount: number;
  transferFees: number;
  balanceBeforeCashout: number | null;
  balanceAfterCashout: number | null;
  collectionCycleAmount: number;
  bostaFeesCycleAmount: number;
  linkedOrderCount: number;
  linkedDeliveredCount: number;
  linkedReturnedCount: number;
  linkedGrossTotal: number;
  linkedFeesTotal: number;
  linkedNetTotal: number;
  linkedAdjustmentsTotal: number;
  linkedCompensationsTotal: number;
  linkedPackingTotal: number;
  linkedPickupTotal: number;
  linkedAdjustmentItems?: LinkedCashoutAdjustmentItem[];
  bankVariance: number;
  isUnlinkedGeneralPayout: boolean;
}

export interface LinkedCashoutAdjustmentItem {
  id: string;
  kind: 'packing' | 'pickup' | 'compensation' | 'adjustment';
  transactionId: string;
  orderRef?: string;
  date: string;
  amount: number;
  category: string;
  categoryAr: string;
  description?: string;
}

export interface TransactionLedgerRow {
  id: string;
  fileName: string;
  rowIndex: number;
  transactionId: string;
  orderRef?: string;
  description?: string;
  date: string;
  category: string;
  categoryAr: string;
  amount: number;
  balance: number | null;
  cashoutId?: string;
  cashoutDate?: string;
  cashoutAmount?: number;
}

export interface WalletBalanceGap {
  id: string;
  fileName: string;
  newerTxId: string;
  olderTxId: string;
  newerDate: string;
  olderDate: string;
  olderBalance: number;
  newerAmount: number;
  expectedNewBalance: number;
  actualNewBalance: number;
  gapAmount: number;
  reasonSummary: string;
}

export interface WalletCompensationAuditEntry {
  id: string;
  transactionId: string;
  date: string;
  category: string;
  categoryAr: string;
  amount: number;
  preVatEquivalent: number;
  cashoutId?: string;
  cashoutDate?: string;
  matchedCompensationOrderId?: string;
  matchedCompensationId?: string;
  matchedCustomerName?: string;
  matchedProduct?: string;
  auditStatus:
    | 'documented_in_comp_sheet'
    | 'undocumented_in_comp_sheet'
    | 'packing_refund'
    | 'balance_adjustment';
  isSuspectedShippingOnlyRefund: boolean;
  inferredNoteAr: string;
}

export interface TransactionsAuditSummary {
  hasTransactionsSheet: boolean;
  currentWalletBalance: number | null;
  totalCollectionCycles: number;
  totalBostaFeesCycles: number;
  netCycleBalance: number;
  totalCashouts: number;
  totalTransferFees: number;
  totalCompensations: number;
  packingMaterialNet: number;
  pickupFeesTotal: number;
  adjustmentsTotal: number;
  unlinkedCashoutTotal: number;
  walletIntegrityStatus: 'verified' | 'mismatch_found' | 'partial_filtered' | 'single_or_empty';
  walletGaps: WalletBalanceGap[];
  walletCompensations: WalletCompensationAuditEntry[];
  undocumentedWalletCompCount: number;
  undocumentedWalletCompAmount: number;
  entries: TransactionCashoutEntry[];
  ledgerRows: TransactionLedgerRow[];
}

export type CompensationAuditVerdict =
  | 'returned_to_warehouse_shipping_refund'
  | 'rto_status_shipping_refund_outside_deliveries'
  | 'true_under_compensated'
  | 'valid_or_full_compensation';

export interface CompensationSheetEntry {
  id: string;
  fileName: string;
  rowIndex: number;
  orderId: string;
  orderReference?: string;
  orderType: string;
  orderStatus: string;
  orderStatusLabel: string;
  compensationId: string;
  compensationAmount: number;
  preVatEquivalent?: number;
  compensationDate: string;
  cashoutId?: string;
  brandName?: string;
  customerName?: string;
  customerPhone?: string;
  packageDescription?: string;
  packageSize?: string;
  pickupCity?: string;
  dropoffCity?: string;
  completedAt?: string;
  confirmedAt?: string;
  matchedOrder: Order | null;
  isPaidOut: boolean;
  expectedProductValue?: number;
  isUnderCompensated?: boolean;
  shortfallAmount?: number;
  underCompReasonAr?: string;
  compAuditVerdict?: CompensationAuditVerdict;
  deliveriesReturnConfirmed?: boolean;
  deliveriesState?: string;
  deliveriesReturnedAt?: string;
  deliveriesReturnAttempts?: number;
  deliveriesCurrentHub?: string;
  shippingRefundBreakdownAr?: string;
}

export interface CompensationsAuditSummary {
  hasCompensationsSheet: boolean;
  totalCompensatedAmount: number;
  paidOutCompensationAmount: number;
  pendingCompensationAmount: number;
  underCompensatedCount: number;
  underCompensatedShortfallAmount: number;
  returnedRtoShippingRefundCount: number;
  outsideDeliveriesRtoCount: number;
  entries: CompensationSheetEntry[];
}

export interface PickupRequestAuditEntry {
  id: string;
  fileName: string;
  rowIndex: number;
  pickupId: string;
  scheduledDate: string;
  creationDate: string;
  brandName?: string;
  businessTier?: string;
  contactName?: string;
  contactNumber?: string;
  addressLine?: string;
  city?: string;
  zone?: string;
  hubName?: string;
  firstMileDistrictCode?: string;
  starName?: string;
  starPhone?: string;
  parcelType?: string;
  repetition?: string;
  noOfSchedulings?: string;
  isFirstPickup?: boolean;
  newPickupId?: string;
  oldPickupId?: string;
  status: string;
  requestedCount: number;
  pickedUpCount: number;
  scannedCount?: number;
  receivedCount?: number;
  confirmedCount?: number;
  sampleTrackingNumber?: string;
  exceptionReason?: string;
  notes?: string;
  variancePickedVsReceived: number;
  variancePickedVsConfirmed?: number;
  isSmallPickupFeeRisk: boolean;
  isRescheduledOrDelayed?: boolean;
  pickupDelayDays?: number;
  assignedDate?: string;
  firstPickedUpDate?: string;
  attemptDate?: string;
  attemptEpochSec?: number | null;
  lastUpdateDate?: string;
  chargedPickupFee?: number;
  chargedTxId?: string;
  chargedCashoutId?: string;
  pickupFeeVerdict?: 'wrongful_deduction' | 'valid_under_limit';
  brandFamily?: string;
  expectedWarehouseBrand?: string;
  sampleTrackingBrand?: string;
  crossBrandSwapId?: string;
  isCrossBrandSwapped?: boolean;
  crossBrandSwapSummary?: string;
  alertFlag:
    | 'wrongful_pickup_fee'
    | 'variance_gap'
    | 'pending_hub_receipt'
    | 'small_pickup_fee_risk'
    | 'canceled'
    | 'ok';
  reasonSummary: string;
}

export interface CrossBrandReturnedTrackingItem {
  trackingKey: string;
  actualBrandName: string;
  expectedReturnWarehouse: string;
  expectedReturnContact?: string;
  routedReturnWarehouse: string;
  routedReturnContact?: string;
  deliveryState: string;
  currentHub?: string;
  customerName?: string;
  dropoffCity?: string;
  packageDescription?: string;
  pickedUpDate?: string;
  updatedAt?: string;
  deliveredAt?: string;
  isAlreadyReturnedToOrigin: boolean;
  isInTransitOrHub: boolean;
}

export interface CrossBrandPickupSwapAlert {
  id: string;
  date: string;
  kind: 'paired_two_way_swap' | 'single_misrouted_pickup';
  pickupId: string;
  recordedBrandName: string;
  warehouseAddress: string;
  warehouseContact?: string;
  warehouseHomeBrand: string;
  actualShipmentsBrand: string;
  pickedUpCount: number;
  confirmedCount?: number;
  sampleTrackingNumber?: string;
  sampleTrackingBrand?: string;
  partnerPickupId?: string;
  partnerWarehouseAddress?: string;
  partnerWarehouseContact?: string;
  partnerWarehouseHomeBrand?: string;
  partnerActualShipmentsBrand?: string;
  partnerPickedUpCount?: number;
  partnerConfirmedCount?: number;
  partnerSampleTrackingNumber?: string;
  affectedTotalShipmentsCount: number;
  affectedReturnsCount: number;
  affectedReturnedShipments: CrossBrandReturnedTrackingItem[];
  reasonSummary: string;
}

export interface PickupFeeAuditEntry {
  id: string;
  transactionId: string;
  txDate: string;
  feeAmount: number;
  cashoutId?: string;
  cashoutDate?: string;
  cashoutAmount?: number;
  matchedSource: 'pickup_requests' | 'deliveries_export' | 'none';
  matchedPickupIds: string[];
  pickupDates: string[];
  shipmentsPickedCount: number;
  scannedCount?: number;
  receivedCount?: number;
  requestedCount?: number;
  minRequiredForFree: number;
  verdict: 'wrongful_deduction' | 'valid_under_limit' | 'unverified_no_pickup_sheet';
  overchargeAmount: number;
  reasonSummary: string;
}

export interface PickupRequestsAuditSummary {
  hasPickupSheet: boolean;
  businessTier?: string;
  totalPickups: number;
  pickedUpRequestsCount: number;
  canceledRequestsCount: number;
  totalPickedUpParcels: number;
  totalReceivedParcels: number;
  varianceGapCount: number;
  confirmedByBusinessMismatchCount: number;
  rescheduledOrDelayedCount: number;
  smallPickupCount: number;
  wrongfulPickupFeeCount: number;
  wrongfulPickupFeeAmount: number;
  crossBrandSwapCount: number;
  crossBrandSwappedReturnsCount: number;
  crossBrandSwaps: CrossBrandPickupSwapAlert[];
  entries: PickupRequestAuditEntry[];
}

export interface BostaCreditEntry {
  id: string;
  fileName: string;
  rowIndex: number;
  businessId?: string;
  transactionId: string;
  trackingNumber?: string;
  manualBoundTracking?: boolean;
  date: string;
  category: string;
  categoryAr: string;
  subCategory?: string;
  amount: number;
  balance: number | null;
  preVatEquivalent?: number;
  inferredReasonAr?: string;
  matchStatus?:
    | 'matched_by_tracking'
    | 'matched_by_fingerprint'
    | 'ambiguous_pool_needs_binding'
    | 'matched_in_deliveries_earlier_cycle'
    | 'surplus_unmatched_voucher'
    | 'spent_deduction';
  candidateTrackingKeys?: string[];
  matchedAnomalyTrackingKey?: string;
  matchedAnomalyCustomerName?: string;
  matchedAnomalyProduct?: string;
  matchedAnomalyZone?: string;
  matchedAnomalySize?: string;
  matchedAnomalyDate?: string;
  matchedAnomalyState?: string;
}

export interface BostaCreditsAuditSummary {
  hasCreditsSheet: boolean;
  currentCreditsBalance: number | null;
  totalAddedCredits: number;
  totalSpentCredits: number;
  voucherCreditsAmount: number;
  packagingPaymentsAmount: number;
  walletIntegrityStatus: 'verified' | 'mismatch_found' | 'single_or_empty';
  matchedVoucherCount: number;
  matchedVoucherAmount: number;
  earlierCycleMatchedCount: number;
  earlierCycleMatchedAmount: number;
  surplusUnmatchedVoucherCount: number;
  surplusUnmatchedVoucherAmount: number;
  uncompensatedRateSizeAnomaliesCount: number;
  uncompensatedRateSizeAnomaliesAmount: number;
  creditsUsedInCashCycles: number;
  entries: BostaCreditEntry[];
}

export interface MissingCompensationAlert {
  id: string;
  alertKind?: 'lost_uncompensated' | 'under_compensated';
  trackingKey: string;
  orderNumber?: string;
  customerName?: string;
  customerPhone?: string;
  brandName?: string;
  dropoffCity?: string;
  packageDescription?: string;
  sheetStatus: string;
  exceptionReason?: string;
  sheetDate?: string;
  estimatedValue: number;
  paidCompensationAmount?: number;
  matchedOrder: Order | null;
  reasonSummary: string;
}

export type BostaZoneId =
  | 'cairo_giza'
  | 'alex_beheira'
  | 'delta_canal'
  | 'north_upper'
  | 'south_upper'
  | 'north_coast'
  | 'sinai_new_valley';

export type BostaPackageSizeId =
  | 'normal'
  | 'large'
  | 'xlarge'
  | 'xxl'
  | 'light_bulky'
  | 'heavy_bulky';

export type BostaServiceTypeId =
  | 'send'
  | 'exchange'
  | 'customer_return_pickup'
  | 'cash_collection'
  | 'rto';

export type BostaZoneSizeRateRow = Record<BostaServiceTypeId, number>;
export type BostaZoneRateTable = Record<BostaPackageSizeId, BostaZoneSizeRateRow>;
export type BostaRateMatrix = Record<BostaZoneId, BostaZoneRateTable>;

export const BOSTA_ZONE_META: Array<{
  id: BostaZoneId;
  labelAr: string;
  subtitleAr: string;
}> = [
  {
    id: 'cairo_giza',
    labelAr: 'القاهرة والجيزة',
    subtitleAr: 'القاهرة، الجيزة، شبرا الخيمة'
  },
  {
    id: 'alex_beheira',
    labelAr: 'الإسكندرية والبحيرة',
    subtitleAr: 'الإسكندرية والبحيرة'
  },
  {
    id: 'delta_canal',
    labelAr: 'الدلتا والقناة',
    subtitleAr: 'الدقهلية، القليوبية، الغربية، كفر الشيخ، المنوفية، الشرقية، دمياط، الإسماعيلية، بورسعيد، السويس'
  },
  {
    id: 'north_upper',
    labelAr: 'شمال الصعيد',
    subtitleAr: 'الفيوم، بني سويف، المنيا، أسيوط، سوهاج'
  },
  {
    id: 'south_upper',
    labelAr: 'جنوب الصعيد',
    subtitleAr: 'قنا، الأقصر، أسوان، البحر الأحمر، مطروح'
  },
  {
    id: 'north_coast',
    labelAr: 'الساحل الشمالي',
    subtitleAr: 'الساحل الشمالي والعلمين'
  },
  {
    id: 'sinai_new_valley',
    labelAr: 'سيناء والوادي الجديد',
    subtitleAr: 'شمال سيناء، جنوب سيناء، الوادي الجديد'
  }
];

export const BOSTA_PACKAGE_SIZE_META: Array<{
  id: BostaPackageSizeId;
  labelAr: string;
  bostaCsvValues: string;
}> = [
  { id: 'normal', labelAr: 'حجم صغير ومتوسط (Normal)', bostaCsvValues: 'Normal / Small / Medium' },
  { id: 'large', labelAr: 'حجم كبير (L)', bostaCsvValues: 'Large' },
  { id: 'xlarge', labelAr: 'حجم أكبر (XL)', bostaCsvValues: 'X-Large' },
  { id: 'xxl', labelAr: 'كيس أبيض (XXL)', bostaCsvValues: 'XXL / White Bag' },
  { id: 'light_bulky', labelAr: 'شحنة كبيرة (Light Bulky)', bostaCsvValues: 'Light Bulky' },
  { id: 'heavy_bulky', labelAr: 'شحنة ضخمة (Heavy Bulky)', bostaCsvValues: 'Heavy Bulky' }
];

export const BOSTA_SERVICE_TYPE_META: Array<{
  id: BostaServiceTypeId;
  labelAr: string;
}> = [
  { id: 'send', labelAr: 'توصيل' },
  { id: 'exchange', labelAr: 'تبديل' },
  { id: 'customer_return_pickup', labelAr: 'إرجاع' },
  { id: 'cash_collection', labelAr: 'تحصيل نقدي' },
  { id: 'rto', labelAr: 'إرجاع لك' }
];

export const DEFAULT_BOSTA_RATE_MATRIX: BostaRateMatrix = {
  cairo_giza: {
    normal: { send: 77, exchange: 94, customer_return_pickup: 102, cash_collection: 82, rto: 68 },
    large: { send: 77, exchange: 94, customer_return_pickup: 102, cash_collection: 82, rto: 68 },
    xlarge: { send: 77, exchange: 94, customer_return_pickup: 102, cash_collection: 82, rto: 68 },
    xxl: { send: 92, exchange: 109, customer_return_pickup: 117, cash_collection: 97, rto: 83 },
    light_bulky: { send: 167, exchange: 184, customer_return_pickup: 192, cash_collection: 172, rto: 158 },
    heavy_bulky: { send: 348, exchange: 365, customer_return_pickup: 499, cash_collection: 479, rto: 339 }
  },
  alex_beheira: {
    normal: { send: 83, exchange: 100, customer_return_pickup: 102, cash_collection: 82, rto: 74 },
    large: { send: 83, exchange: 100, customer_return_pickup: 102, cash_collection: 82, rto: 74 },
    xlarge: { send: 83, exchange: 100, customer_return_pickup: 102, cash_collection: 82, rto: 74 },
    xxl: { send: 98, exchange: 115, customer_return_pickup: 117, cash_collection: 97, rto: 89 },
    light_bulky: { send: 173, exchange: 190, customer_return_pickup: 192, cash_collection: 172, rto: 164 },
    heavy_bulky: { send: 408, exchange: 425, customer_return_pickup: 499, cash_collection: 479, rto: 399 }
  },
  delta_canal: {
    normal: { send: 91, exchange: 108, customer_return_pickup: 102, cash_collection: 82, rto: 82 },
    large: { send: 91, exchange: 108, customer_return_pickup: 102, cash_collection: 82, rto: 82 },
    xlarge: { send: 91, exchange: 108, customer_return_pickup: 102, cash_collection: 82, rto: 82 },
    xxl: { send: 106, exchange: 123, customer_return_pickup: 117, cash_collection: 97, rto: 97 },
    light_bulky: { send: 181, exchange: 198, customer_return_pickup: 192, cash_collection: 172, rto: 172 },
    heavy_bulky: { send: 488, exchange: 505, customer_return_pickup: 499, cash_collection: 479, rto: 479 }
  },
  north_upper: {
    normal: { send: 106, exchange: 123, customer_return_pickup: 102, cash_collection: 82, rto: 97 },
    large: { send: 106, exchange: 123, customer_return_pickup: 102, cash_collection: 82, rto: 97 },
    xlarge: { send: 106, exchange: 123, customer_return_pickup: 102, cash_collection: 82, rto: 97 },
    xxl: { send: 121, exchange: 138, customer_return_pickup: 117, cash_collection: 97, rto: 112 },
    light_bulky: { send: 196, exchange: 213, customer_return_pickup: 192, cash_collection: 172, rto: 187 },
    heavy_bulky: { send: 638, exchange: 655, customer_return_pickup: 499, cash_collection: 479, rto: 629 }
  },
  south_upper: {
    normal: { send: 123, exchange: 140, customer_return_pickup: 102, cash_collection: 82, rto: 114 },
    large: { send: 123, exchange: 140, customer_return_pickup: 102, cash_collection: 82, rto: 114 },
    xlarge: { send: 123, exchange: 140, customer_return_pickup: 102, cash_collection: 82, rto: 114 },
    xxl: { send: 138, exchange: 155, customer_return_pickup: 117, cash_collection: 97, rto: 129 },
    light_bulky: { send: 213, exchange: 230, customer_return_pickup: 192, cash_collection: 172, rto: 204 },
    heavy_bulky: { send: 808, exchange: 825, customer_return_pickup: 499, cash_collection: 479, rto: 799 }
  },
  north_coast: {
    normal: { send: 127, exchange: 144, customer_return_pickup: 102, cash_collection: 82, rto: 118 },
    large: { send: 127, exchange: 144, customer_return_pickup: 102, cash_collection: 82, rto: 118 },
    xlarge: { send: 127, exchange: 144, customer_return_pickup: 102, cash_collection: 82, rto: 118 },
    xxl: { send: 142, exchange: 159, customer_return_pickup: 117, cash_collection: 97, rto: 133 },
    light_bulky: { send: 217, exchange: 234, customer_return_pickup: 192, cash_collection: 172, rto: 208 },
    heavy_bulky: { send: 848, exchange: 865, customer_return_pickup: 499, cash_collection: 479, rto: 839 }
  },
  sinai_new_valley: {
    normal: { send: 141, exchange: 158, customer_return_pickup: 102, cash_collection: 82, rto: 132 },
    large: { send: 141, exchange: 158, customer_return_pickup: 102, cash_collection: 82, rto: 132 },
    xlarge: { send: 141, exchange: 158, customer_return_pickup: 102, cash_collection: 82, rto: 132 },
    xxl: { send: 156, exchange: 173, customer_return_pickup: 117, cash_collection: 97, rto: 147 },
    light_bulky: { send: 231, exchange: 248, customer_return_pickup: 192, cash_collection: 172, rto: 222 },
    heavy_bulky: { send: 988, exchange: 1005, customer_return_pickup: 499, cash_collection: 479, rto: 979 }
  }
};

export interface ZoneRateConfig {
  cairoGizaMax: number;
  deltaAlexMax: number;
  upperCanalRedSeaMax: number;
  largeSizeSurcharge: number;
  minFreePickupShipments?: number;
  rateMatrix?: BostaRateMatrix;
}

export const DEFAULT_ZONE_RATE_CONFIG: ZoneRateConfig = {
  cairoGizaMax: 77,
  deltaAlexMax: 91,
  upperCanalRedSeaMax: 141,
  largeSizeSurcharge: 90,
  minFreePickupShipments: 3,
  rateMatrix: DEFAULT_BOSTA_RATE_MATRIX
};

export interface FeeAnomalyAlert {
  id: string;
  trackingKey: string;
  customerName?: string;
  customerPhone?: string;
  brandName?: string;
  dropoffCity?: string;
  zoneLabelAr?: string;
  packageDescription?: string;
  packageSize?: string;
  dominantProductSize?: string;
  orderType?: string;
  serviceLabelAr?: string;
  sheetStatus: string;
  sheetCashoutId?: string;
  sheetGrossAmount: number;
  sheetFeesAmount: number;
  shippingFees: number;
  expectedBaseShippingFee?: number;
  expectedNormalSizeShippingFee?: number;
  insuranceFees: number;
  openingPackageFees: number;
  vat: number;
  nextDayFees?: number;
  posFees?: number;
  collectionFees?: number;
  zoneExpectedShippingMax?: number;
  mathCheckDiff?: number;
  otherFees: number;
  expectedLimit: number;
  overchargeEstimate: number;
  rateAndSizeOverchargeWithVat?: number;
  netUncompensatedOvercharge: number;
  isRateOrSizeOvercharge?: boolean;
  isReturnedInsuranceAnomaly?: boolean;
  isInvalidOpeningOnUntouchedReturn?: boolean;
  isForbiddenOpenFeeAnomaly?: boolean;
  isZeroCodDeliveredAnomaly?: boolean;
  orderNotes?: string;
  exceptionReason?: string;
  forwardAttempts?: number;
  compensatedInCredits?: boolean;
  compensatedVia?: 'bosta_credits' | 'cash_wallet' | 'compensations_sheet';
  creditVoucherTxId?: string;
  creditVoucherAmount?: number;
  creditVoucherDate?: string;
  creditMatchType?: 'tracking_number' | 'amount_fingerprint';
  anomalyTags: string[];
  matchedOrder: Order | null;
  reasonSummary: string;
}

export interface ZeroAttemptReturnAlert {
  id: string;
  trackingKey: string;
  customerName?: string;
  customerPhone?: string;
  brandName?: string;
  dropoffCity?: string;
  sheetStatus: string;
  shipmentType?: string;
  oldType?: string;
  isPickAndChoose?: boolean;
  isExchangeShipment?: boolean;
  exceptionReason?: string;
  translatedExceptionReason?: string;
  isOutOfCoverage?: boolean;
  forwardAttempts: number;
  totalAttempts: number;
  returnAttempts?: number;
  shippingFeesDeducted: number;
  sheetCashoutId?: string;
  matchedOrder: Order | null;
  reasonSummary: string;
}

export type InternalFraudCategory =
  | 'cancelled_in_store_delivered_in_bosta'
  | 'cod_downgraded_or_zero'
  | 'product_price_anomaly'
  | 'settled_in_store_no_cashout'
  | 'double_waybill_same_order'
  | 'status_conflict_between_sheets';

export interface InternalFraudAlert {
  id: string;
  fraudType: InternalFraudCategory;
  severity: 'critical' | 'high' | 'medium';
  trackingKey: string;
  secondaryTrackingKey?: string;
  orderNumber?: string;
  customerName?: string;
  customerPhone?: string;
  brandName?: string;
  storeAmount: number;
  bostaAmount: number;
  financialRiskAmount: number;
  storeStatus?: string;
  bostaStatus?: string;
  sheetDate?: string;
  referenceSourceLabel?: string;
  priceDropPercent?: number;
  matchedOrder: Order | null;
  reasonSummary: string;
}

export interface ExchangeAuditAlert {
  id: string;
  trackingKey: string;
  secondaryTrackingKey?: string;
  customerName?: string;
  customerPhone?: string;
  brandName?: string;
  dropoffCity?: string;
  packageDescription?: string;
  orderType: string;
  sheetStatus: string;
  shippingFees: number;
  expectedExchangeFee?: number;
  feeOvercharge: number;
  oldItemStatusFlag: 'old_item_unreturned' | 'fee_overcharge' | 'split_send_and_crp' | 'exchange_ok';
  isPickAndChoose?: boolean;
  returnAttemptsCount?: number;
  collectedCod?: number;
  expectedFullCod?: number;
  sheetDate?: string;
  cashoutId?: string;
  reasonSummary: string;
}

export interface CustomerRiskAlert {
  id: string;
  phone: string;
  customerNames: string[];
  cities: string[];
  totalOrders: number;
  deliveredCount: number;
  returnedCount: number;
  returnRatePercent: number;
  totalReturnedFees: number;
  totalReturnedCodValue: number;
  lastOrderDate?: string;
  sampleTrackingKeys: string[];
  riskLevel: 'critical' | 'high' | 'medium';
  reasonSummary: string;
}

export interface StuckReturnAlert {
  id: string;
  trackingKey: string;
  customerName?: string;
  customerPhone?: string;
  brandName?: string;
  dropoffCity?: string;
  packageDescription?: string;
  sheetStatus: string;
  currentHub?: string;
  exceptionReason?: string;
  expectedReturnDate?: string;
  updatedAt?: string;
  daysOverdue: number;
  returnAttemptsCount: number;
  onHoldTrials: number;
  codAmount: number;
  matchedOrder: Order | null;
  wrongReturnWarehouseNote?: string;
  reasonSummary: string;
}

export interface OnlineFlexAuditRow {
  id: string;
  trackingKey: string;
  customerName?: string;
  customerPhone?: string;
  brandName?: string;
  sheetStatus: string;
  sheetPaymentStatus?: string;
  sheetCashoutId?: string;
  onlinePaymentAmount: number;
  depositAmount: number;
  hasFlexShip: boolean;
  flexShipPaid?: boolean;
  flexShipValue: number;
  flexShipAmount: number;
  flexShipFees: number;
  sheetNetPayout: number;
  statusFlag: 'unpaid_flex' | 'untransferred_online' | 'returned_with_flex' | 'settled_ok';
  matchedOrder: Order | null;
  reasonSummary: string;
}

export interface PayoutSlaEntry {
  trackingKey: string;
  customerName?: string;
  cashoutId?: string;
  confirmedDate: string;
  paidDate: string;
  lagDays: number;
  netAmount: number;
  statusFlag?: 'paid_delayed' | 'unpaid_overdue' | 'skipped_out_of_order';
}

export interface PayoutSlaSummary {
  hasPaidAtData: boolean;
  evaluatedCount: number;
  avgLagDays: number;
  maxLagDays: number;
  slaThresholdDays: number;
  delayedCount: number;
  unpaidOverdueCount: number;
  skippedOutOfOrderCount: number;
  delayedAmount: number;
  delayedRows: PayoutSlaEntry[];
}

export interface DeliverySlaItem {
  id: string;
  trackingKey: string;
  customerName?: string;
  customerPhone?: string;
  brandName?: string;
  dropoffCity?: string;
  deliveryState: string;
  expectedPickupDate?: string;
  pickedUpDate?: string;
  expectedDeliveryDate?: string;
  scheduledAt?: string;
  actualDeliveredAt?: string;
  delayDays: number;
  pickupDelayDays: number;
  onHoldTrials: number;
  whatsappStatus?: string;
  notes?: string;
  latestExceptionReason?: string;
  slaCategory: 'returned_after_delay' | 'delivered_late' | 'overdue_active' | 'pickup_delayed';
  reasonSummary: string;
}

export interface DeliverySlaSummary {
  hasDeliveriesSlaData: boolean;
  totalWithExpectedDate: number;
  delayedDeliveredCount: number;
  overdueActiveCount: number;
  returnedAfterDelayCount: number;
  pickupDelayedCount: number;
  onHoldAffectedCount: number;
  whatsappStats: {
    totalWithStatus: number;
    confirmedCount: number;
    confirmedReturnedCount: number;
    confirmedReturnRate: number;
    noResponseCount: number;
    noResponseReturnedCount: number;
    noResponseReturnRate: number;
    failedCount: number;
    failedReturnedCount: number;
    failedReturnRate: number;
  };
  items: DeliverySlaItem[];
}

export interface SuspectedOmittedOrder {
  trackingKey: string;
  customerName?: string;
  brandName?: string;
  sheetGrossAmount: number;
  sheetNetPayout: number;
  matchType: 'exact_net' | 'exact_cod' | 'pair_net';
  pairWithTrackingKey?: string;
  pairWithCustomerName?: string;
  pairCombinedNet?: number;
  diffFromDeficit: number;
}

export type CashoutForensicVerdict =
  | 'verified_exact'
  | 'explained_by_carryover'
  | 'short_cashout_deficit'
  | 'surplus_or_partial_cycles'
  | 'unlinked_no_cycles';

export type BankMatchStatus =
  | 'no_bank_sheet'
  | 'bank_matched_exact'
  | 'bank_short_deposit'
  | 'bank_missing_deposit'
  | 'bank_outside_range'
  | 'bank_rejected_advice';

export interface BankSuggestedMatch {
  bankRowId: string;
  bankDate: string;
  bankAmount: number;
  bankDescription: string;
  bankReference: string;
  cashoutIds: string[];
  totalCashoutAmount: number;
  diff: number;
  confidence: 'high' | 'medium';
  reason: string;
}

export interface CashoutForensicAuditEntry {
  id: string;
  cashoutId: string;
  date: string;
  cashoutAmount: number;
  transferFees: number;
  linkedOrderCount: number;
  linkedDeliveredCount: number;
  linkedReturnedCount: number;
  linkedGrossTotal: number;
  linkedFeesTotal: number;
  linkedNetTotal: number;
  linkedAdjustmentsTotal: number;
  linkedCompensationsTotal: number;
  linkedPackingTotal: number;
  linkedPickupTotal: number;
  expectedFromOrdersNet: number;
  priorCarryOverBalance: number | null;
  endingBalanceAfterCashout: number | null;
  periodUnlinkedAdjustments: number;
  expectedWithCarryOver: number | null;
  rawVariance: number;
  unexplainedVariance: number;
  verdict: CashoutForensicVerdict;
  suspectedOmittedOrders: SuspectedOmittedOrder[];
  bankMatchStatus: BankMatchStatus;
  bankMatchedDate?: string;
  bankMatchedAmount?: number;
  bankMatchedDescription?: string;
  bankMatchedRef?: string;
  bankDepositDiff?: number;
  bankSourceType?: 'pdf_ach' | 'csv_xlsx' | 'receipt_ocr' | 'bank_sms';
  bankAchStatus?: string;
  bankAchReason?: string;
  bankCreditorIban?: string;
  bankCreditorBank?: string;
  bankCreditorName?: string;
  bankDebtorName?: string;
  bankIbanMismatch?: boolean;
  bankCombinedCashoutIds?: string[];
  bankSuggestedMatch?: BankSuggestedMatch;
  bankMatchedFileId?: string;
  bankMatchedFileName?: string;
  bankMatchedPageNumber?: number;
  linkedBrandNames?: string[];
  expectedFromTxCyclesNet?: number;
  reasonSummary: string;
}

export interface PhantomCashoutOrderAlert {
  id: string;
  trackingKey: string;
  customerName?: string;
  brandName?: string;
  sheetCashoutId: string;
  sheetPaymentStatus: string;
  sheetPaidAt?: string;
  sheetDeliveredAt?: string;
  sheetGrossAmount: number;
  sheetFeesAmount: number;
  sheetNetPayout: number;
  status: 'phantom_missing_in_tx' | 'outside_tx_date_range';
  reasonSummary: string;
}

export interface DeliveriesVsCyclesMismatchAlert {
  id: string;
  trackingKey: string;
  customerName?: string;
  brandName?: string;
  dropoffCity?: string;
  deliveriesState: string;
  deliveriesDate?: string;
  cyclesStatus: string;
  deliveriesCod: number;
  cyclesCod: number;
  codDifference: number;
  cyclesNet: number;
  cyclesCashoutId?: string;
  mismatchKind:
    | 'cod_short_in_cycles'
    | 'cod_zero_in_cycles'
    | 'cod_higher_in_cycles'
    | 'delivered_missing_in_cycles';
  reasonSummary: string;
}

export interface BankStatementRow {
  id: string;
  fileId?: string;
  fileName: string;
  rowIndex: number;
  attachmentPageNumber?: number;
  date: string;
  amount: number;
  description: string;
  reference: string;
  matchedCashoutId?: string;
  matchedCashoutIds?: string[];
  matchDiff?: number;
  sourceType?: 'pdf_ach' | 'csv_xlsx' | 'receipt_ocr' | 'bank_sms';
  achStatus?: string;
  achReason?: string;
  transactionId?: string;
  batchId?: string;
  extractedCashoutId?: string;
  extractedBrand?: string;
  creditorIban?: string;
  creditorBank?: string;
  creditorName?: string;
  debtorName?: string;
  isDuplicateRef?: boolean;
  ibanMismatch?: boolean;
  suggestedMatch?: BankSuggestedMatch;
}

export interface CycleTotalsReconciliation {
  hasBothSheets: boolean;
  txCollectionCyclesTotal: number;
  txFeesCyclesTotal: number;
  txNetCyclesTotal: number;
  sheetsAllCodTotal: number;
  sheetsAllFeesTotal: number;
  sheetsAllNetTotal: number;
  sheetsPaidCodTotal: number;
  sheetsPaidFeesTotal: number;
  sheetsPaidNetTotal: number;
  collectionGapVsPaid: number;
  feesGapVsPaid: number;
  netCycleGapVsPaid: number;
  txDateRange: { min: string; max: string } | null;
  cyclesDateRange: { min: string; max: string } | null;
  noteAr: string;
}

export interface CashoutForensicSummary {
  cashoutAudits: CashoutForensicAuditEntry[];
  phantomCashoutOrders: PhantomCashoutOrderAlert[];
  deliveriesVsCyclesMismatches: DeliveriesVsCyclesMismatchAlert[];
  cycleTotalsComparison: CycleTotalsReconciliation;
  hasBankStatementSheet: boolean;
  bankDateRange: { min: string; max: string } | null;
  txDateRange: { min: string; max: string } | null;
  bankRows: BankStatementRow[];
  bankSuggestedMatches: BankSuggestedMatch[];
  bankRejectedCount: number;
  bankIbanMismatchCount: number;
  bankDuplicateRefCount: number;
  shortCashoutCount: number;
  shortCashoutDeficitTotal: number;
  verifiedCashoutCount: number;
  carryOverExplainedCount: number;
  phantomCashoutCount: number;
  phantomCashoutUniqueIds: string[];
  phantomCashoutAmount: number;
  outsideTxRangeCount: number;
  deliveriesCyclesMismatchCount: number;
  deliveriesCyclesShortfallAmount: number;
  bankMatchedCount: number;
  bankMatchedAmount: number;
  bankShortCount: number;
  bankShortAmount: number;
  bankMissingCount: number;
  bankMissingAmount: number;
  bankOutsideRangeCount: number;
}

export interface TwoWayCodAuditResult {
  matchWithStoreOrders: boolean;
  availableSheetBrands: string[];
  sheetRows: SheetAuditRow[];
  matchedReady: SheetAuditRow[];
  collectedUntransferred: SheetAuditRow[];
  notCollectedCustomer: SheetAuditRow[];
  inTransitInSheet: SheetAuditRow[];
  shortPaid: SheetAuditRow[];
  overPaid: SheetAuditRow[];
  duplicates: SheetAuditRow[];
  notFound: SheetAuditRow[];
  uncollectedDelivered: MissingOrderAlert[];
  inTransitOverdue: MissingOrderAlert[];
  missingCompensations: MissingCompensationAlert[];
  feeAnomalies: FeeAnomalyAlert[];
  stuckReturns: StuckReturnAlert[];
  onlineAndFlexAlerts: OnlineFlexAuditRow[];
  zeroAttemptReturns: ZeroAttemptReturnAlert[];
  internalFraudAlerts: InternalFraudAlert[];
  exchangeAudits: ExchangeAuditAlert[];
  customerRiskAlerts: CustomerRiskAlert[];
  transactionsSummary: TransactionsAuditSummary;
  compensationsSummary: CompensationsAuditSummary;
  pickupRequestsSummary: PickupRequestsAuditSummary;
  pickupFeeAudits: PickupFeeAuditEntry[];
  bostaCreditsSummary: BostaCreditsAuditSummary;
  payoutSlaSummary: PayoutSlaSummary;
  deliverySlaSummary: DeliverySlaSummary;
  cashoutForensicSummary: CashoutForensicSummary;
  healthyInTransitCount: number;
  alreadySettledCount: number;
  totals: {
    uncollectedDeliveredAmount: number;
    collectedUntransferredAmount: number;
    collectedUntransferredGross: number;
    inTransitOverdueAmount: number;
    shortPaidDeficitAmount: number;
    overPaidSurplusAmount: number;
    matchedReadyNetAmount: number;
    matchedReadyExpectedNet: number;
    totalSheetNetAmount: number;
    returnedFeesDeducted: number;
    returnedInsuranceCount: number;
    returnedInsuranceWithVat: number;
    returnedOpeningCount: number;
    returnedOpeningWithVat: number;
    returnedUntouchedOpeningCount: number;
    returnedUntouchedOpeningWithVat: number;
    forbiddenOpenFeeCount: number;
    forbiddenOpenFeeWithVat: number;
    returnedConfirmedToWarehouseCount: number;
    returnedNotInWarehouseCount: number;
    returnedStockNotRestoredCount: number;
    zeroCodDeliveredCount: number;
    missingCompensationsAmount: number;
    underCompensatedCount: number;
    underCompensatedShortfallAmount: number;
    totalFeeOverchargeAmount: number;
    grossFeeOverchargeAmount: number;
    compensatedInCreditsFeeAmount: number;
    uncompensatedRateSizeOverchargeAmount: number;
    stuckReturnsValueAmount: number;
    onlineAndFlexAmount: number;
    zeroAttemptFeesAmount: number;
    internalFraudRiskAmount: number;
    productPriceAnomalyCount: number;
    productPriceAnomalyAmount: number;
    exchangeIssueCount: number;
    exchangeRiskAmount: number;
    customerRiskBurnedFees: number;
    wrongfulPickupFeeAmount: number;
    wrongfulPickupFeeCount: number;
    crossBrandSwapCount: number;
    crossBrandSwappedReturnsCount: number;
    undocumentedWalletCompCount: number;
    undocumentedWalletCompAmount: number;
    delayedPayoutsCount: number;
    avgPayoutLagDays: number;
    cashoutShortfallCount: number;
    cashoutShortfallAmount: number;
    phantomCashoutCount: number;
    phantomCashoutAmount: number;
    deliveriesCyclesMismatchCount: number;
    deliveriesCyclesShortfallAmount: number;
    bankMissingDepositCount: number;
    bankMissingDepositAmount: number;
    bankShortDepositCount: number;
    bankShortDepositAmount: number;
  };
}

const ARABIC_INDIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function toWesternDigits(input: unknown): string {
  if (input === null || input === undefined) return '';
  let str = String(input);
  for (let i = 0; i < 10; i++) {
    str = str.replace(new RegExp(ARABIC_INDIC_DIGITS[i], 'g'), String(i));
  }
  return str;
}

export function normalizeTrackingCode(input: unknown): string {
  const s = toWesternDigits(input)
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, '')
    .toUpperCase();
  if (!s || s === 'N/A' || s === 'NA' || s === 'NONE' || s === 'NULL' || s === '-') return '';
  return s;
}

export function normalizePhoneKey(input: unknown): string {
  const digits = toWesternDigits(input).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('20') && digits.length >= 12) {
    return digits.slice(1);
  }
  if (digits.length === 10 && digits.startsWith('1')) {
    return `0${digits}`;
  }
  return digits;
}

export function parseNumericCell(input: unknown): number {
  if (typeof input === 'number') {
    return Number.isFinite(input) ? Math.round(input * 100) / 100 : 0;
  }
  if (input === null || input === undefined) return 0;
  let cleaned = toWesternDigits(input).trim();
  if (!cleaned || cleaned.toUpperCase() === 'N/A' || cleaned === '-') return 0;
  const isParenNeg = cleaned.startsWith('(') && cleaned.endsWith(')');
  // Bosta uses Arabic decimal separator U+066B (٫) in CSV exports! Convert BEFORE stripping noise.
  cleaned = cleaned
    .replace(/\u066B/g, '.')
    .replace(/[\u066C,،\s]/g, '')
    .replace(/[^\d.-]/g, '');
  const val = parseFloat(cleaned);
  if (!Number.isFinite(val)) return 0;
  const signed = isParenNeg ? -Math.abs(val) : val;
  return Math.round(signed * 100) / 100;
}

export function formatSheetDateCell(input: unknown): string {
  if (input === null || input === undefined) return '';
  if (typeof input === 'number' && Number.isFinite(input) && input >= 25000 && input <= 90000) {
    const parsed = XLSX.SSF.parse_date_code(input);
    if (parsed && parsed.y > 1970) {
      const mm = String(parsed.m).padStart(2, '0');
      const dd = String(parsed.d).padStart(2, '0');
      return `${parsed.y}-${mm}-${dd}`;
    }
  }
  const str = String(input).trim();
  if (!str) return '';
  if (/^\d{13}$/.test(str)) {
    const ms = Number(str);
    if (Number.isFinite(ms) && ms > 946684800000) {
      const dt = new Date(ms);
      if (!Number.isNaN(dt.getTime())) {
        return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
      }
    }
  }
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    const num = parseFloat(str);
    if (num >= 25000 && num <= 90000) {
      const parsed = XLSX.SSF.parse_date_code(num);
      if (parsed && parsed.y > 1970) {
        const mm = String(parsed.m).padStart(2, '0');
        const dd = String(parsed.d).padStart(2, '0');
        return `${parsed.y}-${mm}-${dd}`;
      }
    }
  }
  const slashMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[,T\s]+\d{1,2}:\d{2}(?::\d{2})?)?$/.exec(str);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const yyyy = slashMatch[3];
    // Bosta CSV/XLSX exports use MM/DD/YYYY or MM-DD-YYYY, HH:mm:ss; handle DD/MM/YYYY if first > 12
    const month = p1 > 12 ? p2 : p1;
    const day = p1 > 12 ? p1 : p2;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${yyyy}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return str;
}

export function parseSheetTimestampEpochSec(input: unknown): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number' && Number.isFinite(input) && input >= 25000 && input <= 90000) {
    const parsed = XLSX.SSF.parse_date_code(input);
    if (parsed && parsed.y > 1970) {
      return Math.floor(
        Date.UTC(parsed.y, parsed.m - 1, parsed.d, parsed.H || 0, parsed.M || 0, Math.floor(parsed.S || 0)) /
          1000
      );
    }
  }
  const str = String(input).trim();
  if (!str) return null;
  const slashTimeMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})[,T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(str);
  if (slashTimeMatch) {
    const p1 = Number(slashTimeMatch[1]);
    const p2 = Number(slashTimeMatch[2]);
    const yyyy = Number(slashTimeMatch[3]);
    const month = p1 > 12 ? p2 : p1;
    const day = p1 > 12 ? p1 : p2;
    const hh = Number(slashTimeMatch[4]);
    const mm = Number(slashTimeMatch[5]);
    const ss = Number(slashTimeMatch[6] || 0);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return Math.floor(Date.UTC(yyyy, month - 1, day, hh, mm, ss) / 1000);
    }
  }
  const isoTimeMatch = /^(\d{4})-(\d{2})-(\d{2})[,T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(str);
  if (isoTimeMatch) {
    const yyyy = Number(isoTimeMatch[1]);
    const month = Number(isoTimeMatch[2]);
    const day = Number(isoTimeMatch[3]);
    const hh = Number(isoTimeMatch[4]);
    const mm = Number(isoTimeMatch[5]);
    const ss = Number(isoTimeMatch[6] || 0);
    return Math.floor(Date.UTC(yyyy, month - 1, day, hh, mm, ss) / 1000);
  }
  return null;
}

export function detectUploadedSheetRole(
  fileName: string,
  sheetNames: string[],
  headers: string[]
): UploadedSheetRole {
  const lowHeaders = headers.map(h => String(h ?? '').trim().toLowerCase());
  const hasHeader = (patterns: string[], excludes: string[] = []) =>
    lowHeaders.some(
      h => patterns.some(p => h.includes(p)) && !excludes.some(ex => h.includes(ex))
    );
  const hasExactHeader = (names: string[]) => lowHeaders.some(h => names.includes(h));

  const lowName = `${fileName} ${sheetNames.join(' ')}`.toLowerCase();

  // 0. Compensations Export Sheet (Bosta Compensation Table: Compensation Amount / Compensation ID / Compensation Date)
  if (
    hasExactHeader(['compensation amount', 'compensation id']) ||
    hasHeader(['compensation amount', 'compensation date']) ||
    (lowName.includes('compensation') && hasHeader(['order id', 'cash-out id']))
  ) {
    return 'compensations';
  }

  // 0b. Pickup Requests Sheet (Bosta Business Pickup Export: Pickup ID + Scheduled Date / Star Name / Hub Name)
  if (
    hasExactHeader(['pickup id', 'star name']) ||
    hasExactHeader(['pickup id', 'scheduled date']) ||
    (lowName.includes('pickup') && hasHeader(['pickup id', 'hub name']))
  ) {
    return 'pickup_requests';
  }

  // 0c. Bosta Credits Wallet Sheet (business_id, tracking_number, balance, amount, transaction_id, category, sub_category, created_at)
  if (
    (hasExactHeader(['transaction_id']) && hasExactHeader(['balance']) && hasExactHeader(['amount'])) ||
    (lowName.includes('credit') && hasExactHeader(['balance']) && hasExactHeader(['amount']) && hasExactHeader(['category']))
  ) {
    return 'bosta_credits';
  }

  // 1. Transactions Sheet (Bosta Account Statement: Transactions ID / Category / Balance / Cashout Amount)
  if (
    hasExactHeader(['transactions id', 'category', 'balance']) ||
    hasHeader(['transactions id', 'cashout amount', 'cashout date']) ||
    (lowName.includes('transaction') && !hasHeader(['cod', 'delivery state', 'order status']))
  ) {
    return 'transactions';
  }

  // 2. Bosta Orders Sheet (Deliveries Export: Delivery State / Tracking Number / Confirmed Delivery At)
  if (
    hasExactHeader(['delivery state', 'tracking number']) ||
    hasHeader(['delivery state', 'confirmed delivery at'])
  ) {
    return 'bosta_orders';
  }

  // 3. Cash Cycles Sheet (Bosta financial order-level settlement breakdown)
  if (
    hasExactHeader(['payment status', 'cash-out id', 'net value', 'total fees']) ||
    hasHeader(['net value', 'cash-out id']) ||
    (hasHeader(['payment status'], ['flex']) && hasHeader(['cod', 'order status'])) ||
    lowName.includes('cash cycle') ||
    lowName.includes('cash_cycle') ||
    lowName.includes('cashcycle')
  ) {
    return 'cash_cycles';
  }

  // 4. Warehouse / Internal Orders Sheet
  if (
    hasHeader(['صاحب البضاعة', 'المستودع', 'الموكل', 'اسم التاجر', 'merchant']) &&
    !hasHeader(['delivery state', 'confirmed delivery at'])
  ) {
    return 'warehouse_orders';
  }

  // 5. Bank Statement / InstaPay CSV / XLSX (CIB, NBE, Banque Misr, QNB, AlexBank, InstaPay)
  const isNotBostaShipmentSheet = !hasHeader([
    'tracking number',
    'delivery state',
    'cash-out id',
    'transactions id',
    'pickup id',
    'compensation id'
  ]);
  if (
    isNotBostaShipmentSheet &&
    (lowName.includes('bank') ||
      lowName.includes('statement') ||
      lowName.includes('instapay') ||
      lowName.includes('كشف حساب') ||
      lowName.includes('البنك') ||
      lowName.includes('بنك') ||
      lowName.includes('cib') ||
      lowName.includes('nbe') ||
      lowName.includes('qnb') ||
      lowName.includes('banque misr') ||
      (hasHeader(['credit', 'deposit', 'دائن', 'إيداع', 'ايداع', 'وارد', 'له']) &&
        hasHeader([
          'debit',
          'withdrawal',
          'مدين',
          'منصرف',
          'balance',
          'الرصيد',
          'description',
          'narrative',
          'البيان',
          'التفاصيل',
          'value date',
          'تاريخ القيمة'
        ])))
  ) {
    return 'bank_statement';
  }

  // Default fallback
  return hasHeader(['net value', 'صافي', 'total fees', 'شحن'], ['flex'])
    ? 'cash_cycles'
    : 'bosta_orders';
}

function readWorkbookSafely(buffer: ArrayBuffer, fileName: string): XLSX.WorkBook {
  const bytes = new Uint8Array(buffer);
  const isZipXlsx = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b; // PK..
  const isOleXls =
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;
  const lowerName = fileName.toLowerCase();
  const isTextCsv =
    !isZipXlsx &&
    !isOleXls &&
    (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv') || lowerName.endsWith('.txt') || (!lowerName.endsWith('.xls') && !lowerName.endsWith('.xlsx')));

  if (isTextCsv) {
    // Decode as UTF-8 with raw: true so BOM-less Arabic CSV exports keep exact dates, Arabic text, and U+066B decimals!
    let text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    if (text.includes('\uFFFD')) {
      try {
        text = new TextDecoder('windows-1256').decode(bytes);
      } catch {
        // Keep UTF-8 text if windows-1256 isn't supported in environment
      }
    }
    return XLSX.read(text, { type: 'string', raw: true });
  }

  return XLSX.read(buffer, { type: 'array' });
}

export async function parseExcelOrCsvFiles(
  fileList: FileList | File[],
  forcedRole?: UploadedSheetRole,
  preferredPreset: CodCarrierPresetId = 'auto'
): Promise<UploadedSheetFile[]> {
  const files = Array.from(fileList);
  const parsedFiles: UploadedSheetFile[] = [];

  for (const file of files) {
    const buffer = await file.arrayBuffer();
    const workbook = readWorkbookSafely(buffer, file.name);
    const headerSet = new Set<string>();
    const combinedRows: UploadedSheetFile['rows'] = [];

    workbook.SheetNames.forEach(sheetName => {
      const ws = workbook.Sheets[sheetName];
      if (!ws) return;
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
      if (json.length === 0) return;

      json.forEach((rawRow, idx) => {
        Object.keys(rawRow).forEach(k => {
          const cleanKey = String(k).trim();
          if (cleanKey && !cleanKey.startsWith('__EMPTY')) {
            headerSet.add(cleanKey);
          }
        });
        combinedRows.push({
          sheetName,
          rowIndex: idx + 2,
          raw: rawRow
        });
      });
    });

    if (combinedRows.length > 0) {
      const headers = Array.from(headerSet);
      const role = forcedRole || detectUploadedSheetRole(file.name, workbook.SheetNames, headers);
      const detectedCarrier =
        role === 'bank_statement'
          ? { presetId: 'auto' as CodCarrierPresetId, carrierName: 'كشف حساب بنكي' }
          : detectCarrierFromHeadersAndFilename(file.name, headers, preferredPreset);
      parsedFiles.push({
        id: `sheet_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        fileName: file.name,
        role,
        carrierName: detectedCarrier.carrierName,
        presetId: detectedCarrier.presetId,
        sheetNames: workbook.SheetNames,
        headers,
        rows: combinedRows,
        uploadedAt: new Date().toISOString()
      });
    }
  }

  return parsedFiles;
}

const findBestHeader = (
  headers: string[],
  patterns: string[],
  excludePatterns: string[] = []
): string => {
  const normalized = headers.map(h => ({ raw: h, low: h.trim().toLowerCase() }));
  for (const pat of patterns) {
    const exact = normalized.find(
      h => h.low === pat && !excludePatterns.some(ex => h.low.includes(ex))
    );
    if (exact) return exact.raw;
  }
  for (const pat of patterns) {
    const found = normalized.find(
      h => h.low.includes(pat) && !excludePatterns.some(ex => h.low.includes(ex))
    );
    if (found) return found.raw;
  }
  return '';
};

export function autoDetectSheetMapping(
  headers: string[],
  savedProfile?: CodSheetColumnProfile | null,
  carrierPreset: CodCarrierPresetId = 'auto'
): ColumnMappingConfig {
  const presetDef = CARRIER_PRESETS[carrierPreset] || CARRIER_PRESETS.auto;
  const mergePatterns = (presetList: string[], baseList: string[]) =>
    carrierPreset !== 'auto'
      ? Array.from(new Set([...presetList, ...baseList]))
      : Array.from(new Set([...baseList, ...presetList]));

  if (savedProfile && headers.includes(savedProfile.trackingCol)) {
    return {
      amountMode: savedProfile.amountMode,
      trackingCol: savedProfile.trackingCol,
      netAmountCol:
        savedProfile.netAmountCol && headers.includes(savedProfile.netAmountCol)
          ? savedProfile.netAmountCol
          : '',
      grossAmountCol:
        savedProfile.grossAmountCol && headers.includes(savedProfile.grossAmountCol)
          ? savedProfile.grossAmountCol
          : '',
      feesAmountCol:
        savedProfile.feesAmountCol && headers.includes(savedProfile.feesAmountCol)
          ? savedProfile.feesAmountCol
          : '',
      codFeeCol:
        savedProfile.codFeeCol && headers.includes(savedProfile.codFeeCol)
          ? savedProfile.codFeeCol
          : '',
      statusCol:
        savedProfile.statusCol && headers.includes(savedProfile.statusCol)
          ? savedProfile.statusCol
          : '',
      phoneCol:
        savedProfile.phoneCol && headers.includes(savedProfile.phoneCol)
          ? savedProfile.phoneCol
          : '',
      dateCol:
        savedProfile.dateCol && headers.includes(savedProfile.dateCol)
          ? savedProfile.dateCol
          : '',
      paymentStatusCol: findBestHeader(
        headers,
        mergePatterns(presetDef.paymentStatusPatterns, ['payment status', 'حالة الدفع', 'حالة التحويل']),
        ['flex']
      ),
      cashoutIdCol: findBestHeader(
        headers,
        mergePatterns(presetDef.cashoutIdPatterns, ['cash-out id', 'cashout id', 'رقم التحويل', 'cashout_id'])
      ),
      deliveredAtCol: findBestHeader(
        headers,
        mergePatterns(presetDef.deliveredAtPatterns, ['delivered at', 'confirmed delivery at', 'تاريخ التسليم'])
      ),
      businessRefCol: findBestHeader(
        headers,
        mergePatterns(presetDef.referencePatterns, [
          'business reference number',
          'business reference',
          'order reference',
          'الرقم المرجعي',
          'رقم الأوردر'
        ])
      )
    };
  }

  const trackingCol =
    findBestHeader(
      headers,
      mergePatterns(presetDef.trackingPatterns, [
        'tracking number',
        'trackingnumber',
        'tracking_number',
        'airway_bill',
        'airway bill',
        'billcode',
        'barcode',
        'tracking',
        'order id',
        'waybill',
        'awb',
        'بوليصة',
        'بوليصه',
        'رقم الشحنة',
        'رقم الشحنه',
        'رقم البوليصة',
        'رقم التتبع',
        'رقم الطلب',
        'order number',
        'كود الشحنة',
        'كود'
      ])
    ) ||
    headers[0] ||
    '';

  const businessRefCol = findBestHeader(
    headers,
    mergePatterns(presetDef.referencePatterns, [
      'business reference number',
      'business reference',
      'order reference',
      'shipper ref',
      'merchant ref',
      'client_code',
      'businessreference',
      'الرقم المرجعي',
      'مرجع الأوردر',
      'رقم الأوردر الداخلي'
    ])
  );

  const netAmountCol = findBestHeader(
    headers,
    mergePatterns(presetDef.netPatterns, [
      'net value',
      'net payout',
      'net amount',
      'net remitted',
      'net settlement',
      'net payable',
      'payout',
      'transferred',
      'صافي التحويل',
      'صافي التحصيل',
      'الصافي',
      'صافي المستحق',
      'المحول',
      'المستحق للتاجر',
      'صافي',
      'net'
    ]),
    ['phone', 'date']
  );

  const grossAmountCol = findBestHeader(
    headers,
    mergePatterns(presetDef.codPatterns, [
      'cod amount',
      'cod value',
      'cod collected',
      'amount_to_be_collected',
      'cod',
      'collected amount',
      'cash collected',
      'total amount',
      'gross',
      'إجمالي التحصيل',
      'اجمالي التحصيل',
      'المبلغ المحصل',
      'قيمة التحصيل',
      'المطلوب تحصيله',
      'قيمة الاوردر',
      'التحصيل',
      'المحصل',
      'المطلوب',
      'المبلغ',
      'amount'
    ]),
    ['fee', 'رسوم', 'عمولة', 'شحن', 'net', 'صافي', 'cashout', 'online', 'flex', 'deposit']
  );

  const feesAmountCol = findBestHeader(
    headers,
    mergePatterns(presetDef.feesPatterns, [
      'total fees',
      'shipping fee',
      'shipping_fees',
      'shipping cost',
      'delivery fee',
      'delivery_fees',
      'service fee',
      'delivery charge',
      'freight',
      'fees',
      'deduction',
      'مصاريف الشحن',
      'تكلفة الشحن',
      'قيمة الشحن',
      'رسوم الشحن',
      'إجمالي المصاريف',
      'اجمالي الرسوم',
      'الخصم',
      'شحن'
    ]),
    ['address', 'area', 'company', 'منطقة', 'شركة', 'transfer']
  );

  // If feesAmountCol is already Total Fees, it already includes VAT, COD Fees, Insurance & Opening Package Fees!
  const isTotalFeesCol = feesAmountCol.toLowerCase().includes('total') || feesAmountCol.includes('إجمالي');
  const codFeeCol = isTotalFeesCol
    ? ''
    : findBestHeader(headers, [
        'cod fee',
        'collection fee',
        'cash fee',
        'رسوم تحصيل',
        'عمولة تحصيل',
        'ضريبة',
        'vat',
        'تأمين',
        'insurance'
      ]);

  const statusCol = findBestHeader(
    headers,
    mergePatterns(presetDef.statusPatterns, [
      'delivery state',
      'order_status',
      'order status',
      'package status',
      'scan status',
      'last status',
      'status',
      'state',
      'حالة الشحنة',
      'حالة الأوردر',
      'حالة',
      'حاله',
      'الحالة'
    ]),
    ['payment', 'whatsapp', 'flex']
  );

  const paymentStatusCol = findBestHeader(
    headers,
    mergePatterns(presetDef.paymentStatusPatterns, [
      'payment status',
      'payment_status',
      'settlement status',
      'cod status',
      'حالة الدفع',
      'حالة التحويل',
      'حالة التسوية'
    ]),
    ['flex']
  );

  const cashoutIdCol = findBestHeader(
    headers,
    mergePatterns(presetDef.cashoutIdPatterns, [
      'cash-out id',
      'cashout id',
      'cashout_id',
      'collection_code',
      'remittance id',
      'remittance batch',
      'settlement_id',
      'رقم التحويل',
      'رقم التسوية'
    ])
  );

  const deliveredAtCol = findBestHeader(
    headers,
    mergePatterns(presetDef.deliveredAtPatterns, [
      'delivered at',
      'confirmed delivery at',
      'delivery date',
      'delivered_date',
      'pod date',
      'تاريخ التسليم'
    ])
  );

  const phoneCol = findBestHeader(
    headers,
    mergePatterns(presetDef.phonePatterns, [
      'consignee phone',
      'receiver_phone',
      'customer_phone',
      'phone',
      'mobile',
      'tel',
      'هاتف',
      'تليفون',
      'موبايل',
      'جوال',
      'رقم العميل'
    ])
  );

  const dateCol = findBestHeader(
    headers,
    mergePatterns(presetDef.datePatterns, [
      'paid at',
      'payout date',
      'settlement date',
      'delivered at',
      'delivery date',
      'created at',
      'تاريخ التحويل',
      'تاريخ التسليم',
      'التاريخ',
      'date'
    ])
  );

  let amountMode: CodSheetAmountMode = 'net_payout';
  if (grossAmountCol && feesAmountCol && !netAmountCol) {
    amountMode = 'gross_and_fees';
  } else if (grossAmountCol && feesAmountCol && netAmountCol) {
    // Bosta Cash Cycles has COD, Total Fees, AND Net Value — gross_and_fees validates both!
    amountMode = 'gross_and_fees';
  } else if (netAmountCol) {
    amountMode = 'net_payout';
  } else if (grossAmountCol) {
    amountMode = 'gross_only';
  }

  return {
    amountMode,
    trackingCol,
    netAmountCol: netAmountCol || grossAmountCol || '',
    grossAmountCol: grossAmountCol || netAmountCol || '',
    feesAmountCol,
    codFeeCol,
    statusCol,
    phoneCol,
    dateCol,
    paymentStatusCol,
    cashoutIdCol,
    deliveredAtCol,
    businessRefCol
  };
}

export function isOrderPosOrPrepaid(order: Order): boolean {
  const isPos =
    order.channel === 'pos' ||
    order.shippingCompany === 'كاشير - بيع مباشر' ||
    order.shippingArea === 'نقطة البيع' ||
    Boolean(order.id && order.id.startsWith('POS-'));
  if (isPos) return true;
  if (order.status === 'مدفوعة') return true;
  const pm = String(order.paymentMethod || '').toLowerCase();
  const isOnlinePrepaid =
    (pm.includes('card') ||
      pm.includes('instapay') ||
      pm.includes('wallet') ||
      pm.includes('visa') ||
      pm.includes('بطاقة')) &&
    order.paymentStatus === 'مدفوع' &&
    !order.codPayoutBatchId;
  return isOnlinePrepaid;
}

export function isOrderCancelledOrReturned(order: Order): boolean {
  return [
    'ملغي',
    'مؤرشف',
    'مرتجع',
    'فشل_التوصيل',
    'تمت_الاعادة_لشركة_الشحن',
    'مرتجع_بعد_الاستلام'
  ].includes(order.status);
}

export function isOrderDeliveredStatus(order: Order): boolean {
  return ['تم_التوصيل', 'تم_توصيلها', 'تم_التحصيل', 'تم_الاستبدال', 'مرتجع_جزئي'].includes(
    order.status
  );
}

export function isOrderAlreadySettled(
  order: Order,
  settledOrderIdsInBatches: Set<string>
): { settled: boolean; batchNumber?: string } {
  if (order.codPayoutBatchId) {
    return { settled: true, batchNumber: order.codPayoutSheetRef || order.codPayoutBatchId };
  }
  if (settledOrderIdsInBatches.has(order.id)) {
    return { settled: true };
  }
  if (order.status === 'تم_التحصيل' || order.collectionProcessed === true) {
    return { settled: true };
  }
  return { settled: false };
}

export function computeOrderCodExpectation(
  order: Order,
  settings: Settings,
  settledOrderIdsInBatches: Set<string>,
  nowMs: number = Date.now()
): OrderCodExpectation {
  const isPrepaidOrPos = isOrderPosOrPrepaid(order);
  const settledCheck = isOrderAlreadySettled(order, settledOrderIdsInBatches);

  const pl = calculateOrderProfitLoss(order, settings);
  const advancePaidDirectly = Number(order.advancePayment) || 0;
  const rawTotalPrice = Number(order.totalPrice) || 0;
  const calculatedGross =
    pl.netRevenue > 0
      ? Math.max(0, pl.netRevenue - advancePaidDirectly)
      : Math.max(
          0,
          rawTotalPrice > 0
            ? rawTotalPrice
            : Number(order.productPrice || 0) +
                Number(order.shippingFee || 0) +
                Number(order.tax || 0) -
                Number(order.discount || 0) -
                advancePaidDirectly
        );

  const expectedGrossCod = isPrepaidOrPos ? 0 : Math.round(calculatedGross * 100) / 100;
  const expectedCarrierFees = isPrepaidOrPos ? 0 : Math.round((pl.carrierFees || 0) * 100) / 100;
  const expectedCarrierBankNet = Math.max(
    0,
    Math.round((expectedGrossCod - expectedCarrierFees) * 100) / 100
  );
  const prepaidShippingPointsUsed = isPrepaidOrPos ? 0 : getEffectivePrepaidShippingPoints(order);
  const recordedOverage = isPrepaidOrPos ? 0 : Math.max(0, Number(order.shippingOverageDeducted || 0));
  const expectedMerchantFees = Math.max(
    recordedOverage,
    Math.round((expectedCarrierFees - prepaidShippingPointsUsed) * 100) / 100
  );
  const expectedNetPayout = Math.max(
    0,
    Math.round((expectedGrossCod - expectedMerchantFees) * 100) / 100
  );

  const dateSource =
    order.lastShippingEventAt || order.confirmedAt || order.date || order.createdAt || '';
  const parsedMs = dateSource ? new Date(dateSource).getTime() : nowMs;
  const orderDateMs = Number.isFinite(parsedMs) ? parsedMs : nowMs;
  const daysElapsed = Math.max(0, Math.floor((nowMs - orderDateMs) / 86400000));

  return {
    order,
    isPrepaidOrPos,
    isAlreadySettled: settledCheck.settled,
    settledBatchNumber: settledCheck.batchNumber,
    expectedGrossCod,
    expectedCarrierFees,
    expectedCarrierBankNet,
    prepaidShippingPointsUsed,
    expectedMerchantFees,
    expectedNetPayout,
    orderDateMs,
    daysElapsed
  };
}

const isReturnedOrUncollectedStatus = (statusStr: string): boolean => {
  const low = statusStr.trim().toLowerCase();
  if (!low) return false;
  if (isExchangedStatusText(low)) return false;
  return (
    low.includes('return') ||
    low.includes('cancel') ||
    low.includes('terminat') ||
    low.includes('deleted') ||
    low.includes('exception') ||
    low.includes('fail') ||
    low.includes('lost') ||
    low.includes('damaged') ||
    low.includes('rto') ||
    low.includes('مرتجع') ||
    low.includes('ملغي') ||
    low.includes('إلغاء') ||
    low.includes('الغاء') ||
    low.includes('محذوف') ||
    low.includes('مرفوض') ||
    low.includes('رافض') ||
    low.includes('تعذر') ||
    low.includes('فشل')
  );
};

const isSheetInTransitStatus = (statusStr: string): boolean => {
  const low = statusStr.trim().toLowerCase();
  if (!low) return false;
  return (
    low.includes('ready to dispatch') ||
    low.includes('picked up') ||
    low.includes('received at warehouse') ||
    low.includes('in transit') ||
    low.includes('out for delivery') ||
    low.includes('heading') ||
    low.includes('in progress') ||
    low.includes('on the way') ||
    low.includes('hub') ||
    low.includes('قيد الشحن') ||
    low.includes('قيد التوصيل') ||
    low.includes('جاري التوصيل') ||
    low.includes('خرج للتسليم') ||
    low.includes('مع المندوب') ||
    low.includes('بالمخزن') ||
    low.includes('في المخزن') ||
    low.includes('تم الاستلام من التاجر')
  );
};

const isExplicitDeliveredStatus = (statusStr: string): boolean => {
  const low = statusStr.trim().toLowerCase();
  if (!low) return false;
  if (isExchangedStatusText(low)) return true;
  return (
    low === 'delivered' ||
    low.includes('delivered') ||
    low.includes('signed') ||
    low.includes('completed') ||
    low.includes('تم التسليم') ||
    low.includes('تم التوصيل') ||
    low.includes('تم التحصيل') ||
    low.includes('سلمت') ||
    low.includes('مسلم')
  );
};

const isExplicitNotPaid = (paymentStatusStr: string): boolean => {
  const low = paymentStatusStr.trim().toLowerCase();
  if (!low) return false;
  return (
    low === 'not paid' ||
    low === 'unpaid' ||
    low.includes('not paid') ||
    low.includes('pending') ||
    low.includes('غير مدفوع') ||
    low.includes('لم يدفع')
  );
};

const isExplicitPaid = (paymentStatusStr: string): boolean => {
  const low = paymentStatusStr.trim().toLowerCase();
  if (!low) return false;
  return (
    (low === 'paid' || low.includes('paid') || low.includes('مدفوع') || low.includes('محول')) &&
    !isExplicitNotPaid(low)
  );
};

const isMeaningfulCellVal = (v: unknown): boolean => {
  if (v === undefined || v === null) return false;
  const s = String(v).trim();
  if (!s) return false;
  const low = s.toLowerCase();
  return low !== 'n/a' && low !== 'na' && low !== '-' && low !== '--' && low !== '<nil>' && low !== 'null' && low !== 'none';
};

const pickCell = (
  raw: Record<string, unknown>,
  colName?: string,
  fallbackNames: string[] = [],
  excludeSubstrings: string[] = []
): unknown => {
  if (colName && isMeaningfulCellVal(raw[colName])) return raw[colName];
  const keys = Object.keys(raw);
  for (const pat of fallbackNames) {
    const exact = keys.find(k => k.trim().toLowerCase() === pat);
    if (exact && isMeaningfulCellVal(raw[exact])) return raw[exact];
    const found = keys.find(k => {
      const low = k.trim().toLowerCase();
      return low.includes(pat) && !excludeSubstrings.some(ex => low.includes(ex));
    });
    if (found && isMeaningfulCellVal(raw[found])) return raw[found];
  }
  return '';
};

const SHIPMENT_TYPE_EXCLUDE_SUBSTRINGS = [
  'payment',
  'package',
  'account',
  'business',
  'fee',
  'size',
  'pickup city',
  'pickup date',
  'pickup hub',
  'pickup id',
  'pickup request',
  'expected pickup',
  'picked',
  'pickup address',
  'pickup fee',
  'voucher',
  'transaction',
  'match',
  'alert',
  'fraud',
  'bank',
  'card'
];

export const isExchangeShipmentType = (...values: Array<unknown>): boolean =>
  values.some(v => isExchangeDeliveryType(v));

export const isPickAndChooseShipmentType = (...values: Array<unknown>): boolean =>
  values.some(v => isPickAndChooseDeliveryType(v));

export const isCustomerReturnPickupShipmentType = (...values: Array<unknown>): boolean =>
  !isExchangeShipmentType(...values) && values.some(v => isCustomerReturnPickupType(v));

export const isReplacementOrCrpShipmentType = (...values: Array<unknown>): boolean =>
  isExchangeShipmentType(...values) ||
  isCustomerReturnPickupShipmentType(...values) ||
  values.some(v =>
    /compensat|return|crp|\brto\b|25|استرجاع|إسترجاع|إرجاع|تعويض|صيانة|سحب من العميل/i.test(
      unwrapBostaDeliveryType(v)
    )
  );

export const isGenericSendShipmentType = (val: unknown): boolean => {
  const t = unwrapBostaDeliveryType(val).toLowerCase();
  return (
    !t ||
    t === 'send' ||
    t === '10' ||
    t === 'deliver' ||
    t === 'delivery' ||
    t === 'package delivery' ||
    t === 'توصيل' ||
    t === 'توصيل شحنة'
  );
};

export const isGenericOrRtoShipmentType = (val: unknown): boolean => {
  const t = unwrapBostaDeliveryType(val).toLowerCase();
  return (
    isGenericSendShipmentType(t) ||
    t === 'rto' ||
    t === 'return to origin' ||
    t === 'returned to origin' ||
    t === 'returning to origin' ||
    t === 'return to business' ||
    t === 'returned to business'
  );
};

export const isBostaPickAndChooseReturnFeeFingerprint = (
  feesAmount: number,
  preVatShippingFees = 0
): boolean => {
  const f = Math.abs(feesAmount);
  const s = Math.abs(preVatShippingFees);
  // Bosta Alexandria / Zone 2 PICK_AND_CHOOSE + RTO tariff = 86.32 pre-VAT (98.41 with 14% VAT)
  if (Math.abs(f - 98.41) <= 0.06 || Math.abs(s - 86.32) <= 0.06) return true;
  if (s > 0 && Math.abs((s * 100) % 100 - 32) <= 2 && s >= 78 && s <= 115) return true;
  return false;
};

export const pickExceptionReasonCell = (raw: Record<string, unknown>): string => {
  const direct = String(
    pickCell(
      raw,
      undefined,
      [
        'latest exception reason',
        'exception reason',
        'last exception reason',
        'return reason',
        'reason of return',
        'cancellation reason',
        'cancel reason',
        'termination reason',
        'failure reason',
        'undelivered reason',
        'rejection reason',
        'action required reason',
        'waiting action reason',
        'on hold reason',
        'hold reason',
        'delivery sub state',
        'sub state',
        'sub-state',
        'state reason',
        'exception',
        'reason',
        'سبب الاستثناء',
        'سبب الإرجاع',
        'سبب الارتجاع',
        'سبب الرفض',
        'سبب الإلغاء',
        'سبب التأخير',
        'سبب عدم التسليم'
      ],
      ['code', 'count', 'date', 'time', 'number', 'id']
    ) || ''
  ).trim();
  const genericStates = [
    'delivered',
    'returned to origin',
    'returned to business',
    'returned',
    'returning to origin',
    'in transit',
    'picked up',
    'created',
    'package received',
    'out for delivery'
  ];
  if (direct && !genericStates.includes(direct.toLowerCase())) {
    return direct;
  }
  const notesCell = String(
    pickCell(raw, undefined, ['notes', 'delivery notes', 'courier notes', 'ملاحظات']) || ''
  ).trim();
  if (
    notesCell &&
    /خارج[\s_-]*نطاق|تغطي|out\s*of[\s\w-]*coverage|uncovered|out\s*of[\s\w-]*zone|لا يرد|مغلق|رفض|تأجيل|عنوان غير|wrong address|no answer|switched off|refused|postponed/i.test(
      notesCell
    )
  ) {
    return notesCell;
  }
  return '';
};

export const isOutOfCoverageExceptionText = (...values: Array<unknown>): boolean =>
  values.some(v =>
    /out\s*of[\s\w-]*coverage|out\s*of[\s\w-]*zone|out\s*of[\s\w-]*service\s*area|uncovered\s*(?:area|zone|city|region)|(?:area|zone|address|location)\s*(?:is\s*)?not\s*covered|coverage\s*area|خارج[\s_-]*نطاق[\s_-]*التغطي|خارج[\s_-]*التغطي|منطقة[\s_-]*غير[\s_-]*مغطاة/i.test(
      String(v || '')
    )
  );

export const pickShipmentTypeCells = (
  raw: Record<string, unknown>,
  colName?: string
): { primaryType: string; oldType: string; effectiveType: string } => {
  const primaryType = unwrapBostaDeliveryType(
    pickCell(
      raw,
      colName,
      [
        'order type',
        'service type',
        'delivery type',
        'shipment type',
        'pickup type',
        'return type',
        'type',
        'نوع الشحنة',
        'نوع الطلب',
        'نوع الأوردر',
        'النوع'
      ],
      SHIPMENT_TYPE_EXCLUDE_SUBSTRINGS
    )
  );
  const oldType = unwrapBostaDeliveryType(
    pickCell(
      raw,
      undefined,
      [
        'old type',
        'previous type',
        'original type',
        'النوع السابق',
        'نوع سابق',
        'نوع الشحنة السابق'
      ],
      SHIPMENT_TYPE_EXCLUDE_SUBSTRINGS
    )
  );
  const effectiveType =
    (isPickAndChooseShipmentType(oldType) ||
      isExchangeShipmentType(oldType) ||
      isCustomerReturnPickupShipmentType(oldType)) &&
    isGenericOrRtoShipmentType(primaryType)
      ? oldType
      : isGenericOrRtoShipmentType(primaryType) && oldType
      ? oldType
      : primaryType || oldType;
  return { primaryType, oldType, effectiveType };
};

export const resolveEffectiveShipmentType = (
  primaryType?: unknown,
  oldType?: unknown,
  fallbackOpType?: unknown,
  fallbackOldOpType?: unknown,
  matchedOrder?: Order | null,
  extraType?: unknown
): string => {
  const p = unwrapBostaDeliveryType(primaryType);
  const o = unwrapBostaDeliveryType(oldType);
  const f = unwrapBostaDeliveryType(fallbackOpType);
  const fo = unwrapBostaDeliveryType(fallbackOldOpType);
  const ex = unwrapBostaDeliveryType(extraType);
  const ordBosta = unwrapBostaDeliveryType(matchedOrder?.bostaDeliveryType);
  const ordPartial = matchedOrder?.shipmentType === 'partial_delivery' ? 'PICK_AND_CHOOSE' : '';
  const ordExchange =
    matchedOrder?.shipmentType === 'exchange' || matchedOrder?.orderType === 'exchange'
      ? 'EXCHANGE'
      : '';
  const ordCrp =
    matchedOrder?.shipmentType === 'return' ||
    matchedOrder?.shipmentType === 'maintenance_pickup' ||
    matchedOrder?.orderType === 'maintenance'
      ? 'CRP'
      : '';

  const candidates = [p, o, f, fo, ordBosta, ordPartial, ordExchange, ordCrp, ex].filter(Boolean);
  if (isGenericOrRtoShipmentType(p)) {
    const pickHit = candidates.find(c => isPickAndChooseShipmentType(c));
    if (pickHit) return pickHit;
    const exchangeHit = candidates.find(c => isExchangeShipmentType(c));
    if (exchangeHit) return exchangeHit;
    const crpHit = candidates.find(c => isCustomerReturnPickupShipmentType(c));
    if (crpHit) return crpHit;
    const nonGeneric = candidates.find(c => !isGenericOrRtoShipmentType(c));
    if (nonGeneric) return nonGeneric;
  }
  return p || candidates[0] || '';
};

const pickOnlinePaymentCell = (raw: Record<string, unknown>): number =>
  Math.max(
    0,
    parseNumericCell(
      pickCell(
        raw,
        undefined,
        [
          'online payment amount',
          'online payment',
          'online amount',
          'paid online',
          'card payment amount',
          'card amount',
          'pos amount',
          'electronic payment',
          'مبلغ الدفع الأونلاين',
          'مبلغ الدفع الاونلاين',
          'دفع أونلاين',
          'دفع اونلاين',
          'تحصيل أونلاين',
          'تحصيل اونلاين',
          'دفع إلكتروني',
          'دفع الكتروني',
          'تحصيل بالفيزا'
        ],
        ['fee', 'رسوم', 'عمولة', 'status', 'حالة']
      )
    )
  );

const pickDepositAmountCell = (raw: Record<string, unknown>): number =>
  Math.max(
    0,
    parseNumericCell(
      pickCell(
        raw,
        undefined,
        ['deposit amount', 'prepaid amount', 'عربون', 'مبلغ العربون', 'دفعة مقدمة'],
        ['fee', 'رسوم']
      )
    )
  );

const pickOnlinePaymentFeesCell = (raw: Record<string, unknown>): number =>
  Math.abs(
    parseNumericCell(
      pickCell(raw, undefined, [
        'online payment fees',
        'online fees',
        'card fees',
        'electronic payment fees',
        'رسوم الدفع الأونلاين',
        'رسوم الدفع الاونلاين',
        'رسوم الفيزا'
      ])
    )
  );

const pickCarrierPaymentMethodCell = (raw: Record<string, unknown>): string =>
  String(
    pickCell(
      raw,
      undefined,
      [
        'payment method',
        'payment type',
        'collection method',
        'collection type',
        'طريقة الدفع',
        'طريقة التحصيل',
        'نوع الدفع',
        'وسيلة الدفع'
      ],
      ['status', 'flex', 'حالة']
    ) || ''
  ).trim();

const pickBostaCreditsCell = (raw: Record<string, unknown>): number =>
  Math.abs(
    parseNumericCell(
      pickCell(
        raw,
        undefined,
        [
          'bosta credits',
          'bosta credit',
          'bosta points',
          'credits used',
          'points used',
          'used points',
          'used credits',
          'points discount',
          'credits discount',
          'wallet credits',
          'points deduction',
          'خصم النقاط',
          'خصم من النقاط',
          'نقاط بوسطة',
          'رصيد النقاط المخصوم',
          'المخصوم من النقاط',
          'النقاط'
        ],
        ['balance', 'current', 'remaining', 'رصيد حالي', 'الرصيد المتبقي']
      )
    )
  );

export function runTwoWayCodAudit(params: {
  orders: Order[];
  settings: Settings;
  uploadedFiles: UploadedSheetFile[];
  mapping: ColumnMappingConfig;
  toleranceEgp: number;
  graceDaysForInTransit: number;
  maxExpectedShippingFee?: number;
  zoneRates?: ZoneRateConfig;
  carrierFilter?: string;
  sheetBrandFilter?: string;
  matchWithStoreOrders?: boolean;
  enableProductPriceAudit?: boolean;
  productPriceAuditSource?: 'hybrid' | 'inventory_only' | 'sheet_median';
  manualMatches?: Record<string, string>;
  manualCreditTrackingMap?: Record<string, string>;
  manualBankMatches?: Record<string, string>;
  expectedCreditorIban?: string;
  carrierPreset?: CodCarrierPresetId;
  nowMs?: number;
}): TwoWayCodAuditResult {
  const {
    orders,
    settings,
    uploadedFiles,
    mapping,
    toleranceEgp,
    graceDaysForInTransit,
    maxExpectedShippingFee = 110,
    zoneRates = DEFAULT_ZONE_RATE_CONFIG,
    carrierFilter = 'all',
    sheetBrandFilter = 'all',
    matchWithStoreOrders = true,
    enableProductPriceAudit = true,
    productPriceAuditSource = 'hybrid',
    manualMatches = {},
    manualCreditTrackingMap = {},
    manualBankMatches = {},
    expectedCreditorIban = '',
    carrierPreset = 'auto',
    nowMs = Date.now()
  } = params;

  const batches: CodSettlementBatch[] = settings.codReconciliationBatches || [];
  const settledOrderIdsInBatches = new Set<string>();
  const batchNumberByOrderId = new Map<string, string>();
  batches.forEach(b => {
    (b.settledOrderIds || []).forEach(oid => {
      settledOrderIdsInBatches.add(oid);
      batchNumberByOrderId.set(oid, b.batchNumber);
    });
  });

  // Store Orders Index (used when matchWithStoreOrders === true)
  const waybillMap = new Map<string, Order>();
  const orderNumberMap = new Map<string, Order>();
  const phoneOrdersMap = new Map<string, Order[]>();
  const expectationsByOrderId = new Map<string, OrderCodExpectation>();

  if (matchWithStoreOrders) {
    orders.forEach(order => {
      const exp = computeOrderCodExpectation(order, settings, settledOrderIdsInBatches, nowMs);
      if (!exp.settledBatchNumber && batchNumberByOrderId.has(order.id)) {
        exp.settledBatchNumber = batchNumberByOrderId.get(order.id);
      }
      expectationsByOrderId.set(order.id, exp);

      const wbKeys = [
        order.waybillNumber,
        order.bostaTrackingNumber,
        order.turboTrackingNumber,
        order.bostaDeliveryId,
        order.turboDeliveryId,
        order.returnTrackingNumber
      ];
      wbKeys.forEach(k => {
        const norm = normalizeTrackingCode(k);
        if (norm && !waybillMap.has(norm)) waybillMap.set(norm, order);
      });

      const idKeys = [order.orderNumber, order.referenceNumber, order.platformOrderId, order.id];
      idKeys.forEach(k => {
        const norm = normalizeTrackingCode(k);
        if (norm && !orderNumberMap.has(norm)) orderNumberMap.set(norm, order);
      });

      const phoneKey = normalizePhoneKey(order.customerPhone);
      if (phoneKey) {
        const list = phoneOrdersMap.get(phoneKey) || [];
        list.push(order);
        phoneOrdersMap.set(phoneKey, list);
      }
    });
  }

  // Separate uploaded files by role (newest-uploaded first so updated snapshots override older files)
  const sortNewestFilesFirst = (files: UploadedSheetFile[]): UploadedSheetFile[] =>
    files
      .map((f, idx) => ({ f, idx, ts: Date.parse(f.uploadedAt || '') || 0 }))
      .sort((a, b) => (b.ts !== a.ts ? b.ts - a.ts : b.idx - a.idx))
      .map(x => x.f);

  const cashCycleFiles = sortNewestFilesFirst(uploadedFiles.filter(f => f.role === 'cash_cycles'));
  const bostaOrderFiles = sortNewestFilesFirst(uploadedFiles.filter(f => f.role === 'bosta_orders'));
  const warehouseFiles = sortNewestFilesFirst(uploadedFiles.filter(f => f.role === 'warehouse_orders'));
  const transactionFiles = sortNewestFilesFirst(uploadedFiles.filter(f => f.role === 'transactions'));
  const compensationFiles = sortNewestFilesFirst(uploadedFiles.filter(f => f.role === 'compensations'));
  const pickupFiles = sortNewestFilesFirst(uploadedFiles.filter(f => f.role === 'pickup_requests'));
  const creditsFiles = sortNewestFilesFirst(uploadedFiles.filter(f => f.role === 'bosta_credits'));
  const bankStatementFiles = sortNewestFilesFirst(uploadedFiles.filter(f => f.role === 'bank_statement'));

  // Pre-index Bosta Credits shipping/order deductions by tracking number so sheetRows & feeAnomalies recognize Points usage
  const pointsDeductedInCreditsByTracking = new Map<string, number>();
  const seenPreCreditDedupe = new Set<string>();
  creditsFiles.forEach(file => {
    file.rows.forEach(entry => {
      const raw = entry.raw;
      const txId = normalizeTrackingCode(
        pickCell(raw, undefined, ['transaction_id', 'transactions id', 'transaction id'])
      );
      const trackingFromSheet = normalizeTrackingCode(
        pickCell(raw, undefined, ['tracking_number', 'tracking number', 'order id', 'waybill'])
      );
      const manualTrk = txId ? normalizeTrackingCode(manualCreditTrackingMap[txId]) : '';
      const trk = trackingFromSheet || manualTrk;
      const amt = parseNumericCell(pickCell(raw, undefined, ['amount', 'credit amount']));
      const dateStr = formatSheetDateCell(
        pickCell(raw, undefined, ['created_at', 'created at', 'date'])
      );
      const catLow = String(pickCell(raw, undefined, ['category']) || '')
        .trim()
        .toLowerCase();
      const subCatLow = String(pickCell(raw, undefined, ['sub_category', 'sub category']) || '')
        .trim()
        .toLowerCase();
      if (!trk || !(amt < 0)) return;
      const isPackaging =
        catLow.includes('packaging') ||
        catLow.includes('packing') ||
        subCatLow.includes('packaging') ||
        subCatLow.includes('packing') ||
        catLow.includes('تغليف') ||
        subCatLow.includes('تغليف');
      if (isPackaging) return;
      const dedupeKey = txId ? `${txId}|${amt}|${dateStr}` : `${file.fileName}_${entry.rowIndex}`;
      if (seenPreCreditDedupe.has(dedupeKey)) return;
      seenPreCreditDedupe.add(dedupeKey);
      const prevAmt = pointsDeductedInCreditsByTracking.get(trk) || 0;
      pointsDeductedInCreditsByTracking.set(
        trk,
        Math.round((prevAmt + Math.abs(amt)) * 100) / 100
      );
    });
  });

  // Index Cash Cycles by Tracking / Order Id so we know which Bosta Orders entered Cash Cycles
  const cashCyclesByKey = new Map<
    string,
    {
      fileName: string;
      rowIndex: number;
      cod: number;
      onlinePaymentAmount: number;
      depositAmount: number;
      isCarrierOnlinePayment?: boolean;
      pointsCreditsUsed: number;
      fees: number;
      shippingFees: number;
      net: number;
      paymentStatus: string;
      cashoutId: string;
      orderStatus: string;
      orderType: string;
      oldType: string;
    }
  >();

  const bostaOrdersByKey = new Map<
    string,
    {
      trackingKey: string;
      businessRefKey: string;
      deliveryState: string;
      codAmount: number;
      deliveredAt: string;
      phoneRaw: string;
    }
  >();

  // Extra operational metadata from Bosta Deliveries Export for Stuck Returns, Lost/Damaged, Zero-Attempt Returns & Fraud hunters
  const bostaOpMetaByKey = new Map<
    string,
    {
      trackingKey: string;
      businessRefKey: string;
      deliveryState: string;
      exceptionReason: string;
      currentHub: string;
      expectedReturnDate: string;
      expectedPickupDate: string;
      expectedDeliveryDate: string;
      scheduledAt: string;
      pickedUpDate: string;
      pickedUpEpochSec: number | null;
      deliveredAt: string;
      createdAt: string;
      updatedAt: string;
      forwardAttemptsCount: number;
      totalAttemptsCount: number;
      returnAttemptsCount: number;
      onHoldTrials: number;
      codAmount: number;
      onlinePaymentAmount?: number;
      depositAmount?: number;
      carrierPaymentMethod?: string;
      isCarrierOnlinePayment?: boolean;
      pointsCreditsUsed?: number;
      sheetType: string;
      oldType: string;
      brandName: string;
      customerName: string;
      phoneRaw: string;
      dropoffAddress: string;
      dropoffCity: string;
      packageDescription: string;
      awbPrinted: string;
      whatsappStatus: string;
      notes: string;
      hasFlexShip: boolean;
      flexShipPaid?: boolean;
      flexShipValue: number;
    }
  >();

  const bostaOpMetaByRef = new Map<
    string,
    typeof bostaOpMetaByKey extends Map<string, infer V> ? V : never
  >();

  // First pass: index Bosta Orders and Cash Cycles
  bostaOrderFiles.forEach(file => {
    file.rows.forEach(entry => {
      const raw = entry.raw;
      const tKey = normalizeTrackingCode(
        pickCell(raw, mapping.trackingCol, ['tracking number', 'tracking', 'waybill', 'order id'])
      );
      const refKey = normalizeTrackingCode(
        pickCell(raw, mapping.businessRefCol, ['business reference number', 'business reference', 'order reference'])
      );
      const dState = String(
        pickCell(raw, mapping.statusCol, ['delivery state', 'order status', 'status']) || ''
      ).trim();
      const cod = parseNumericCell(pickCell(raw, mapping.grossAmountCol, ['cod amount', 'cod']));
      const opOnlineAmt = pickOnlinePaymentCell(raw);
      const opDepositAmt = pickDepositAmountCell(raw);
      const opPayMethod = pickCarrierPaymentMethodCell(raw);
      const opIsOnline =
        opOnlineAmt > 0 || opDepositAmt > 0 || isCarrierOnlinePaymentMethod(opPayMethod);
      const opPointsUsed =
        pickBostaCreditsCell(raw) ||
        (tKey ? pointsDeductedInCreditsByTracking.get(tKey) || 0 : 0);
      const delAt = formatSheetDateCell(
        pickCell(raw, mapping.deliveredAtCol, ['delivered at', 'confirmed delivery at'])
      );
      const createdAt = formatSheetDateCell(pickCell(raw, undefined, ['created at']));
      const ph = normalizePhoneKey(pickCell(raw, mapping.phoneCol, ['consignee phone', 'phone']));
      const expRetDate = formatSheetDateCell(pickCell(raw, undefined, ['expected return date']));
      const expPickupDate = formatSheetDateCell(pickCell(raw, undefined, ['expected pickup date']));
      const expDeliveryDate = formatSheetDateCell(pickCell(raw, undefined, ['expected delivery date']));
      const scheduledAt = formatSheetDateCell(pickCell(raw, undefined, ['scheduled at']));
      const pickedUpRawCell = pickCell(raw, undefined, ['picked-up date', 'picked up date']);
      const pickedUpDate = formatSheetDateCell(pickedUpRawCell);
      const pickedUpEpochSec = parseSheetTimestampEpochSec(pickedUpRawCell);
      const updatedAt = formatSheetDateCell(pickCell(raw, undefined, ['updated at']));
      const currentHub = String(pickCell(raw, undefined, ['current hub', 'المحطة']) || '').trim();
      const exceptionReason = pickExceptionReasonCell(raw);
      const fwdRaw = pickCell(raw, undefined, ['forward attempts count']);
      const totAttRaw = pickCell(raw, undefined, ['number of attempts']);
      const forwardAttemptsCount = fwdRaw !== '' && fwdRaw !== undefined ? parseNumericCell(fwdRaw) : -1;
      const totalAttemptsCount = totAttRaw !== '' && totAttRaw !== undefined ? parseNumericCell(totAttRaw) : -1;
      const returnAttemptsCount = parseNumericCell(pickCell(raw, undefined, ['return attempts count']));
      const onHoldTrials = parseNumericCell(pickCell(raw, undefined, ['on hold trials number']));
      const { primaryType: rawBostaPrimaryType, oldType, effectiveType: resolvedBostaType } =
        pickShipmentTypeCells(raw);
      const sheetType =
        isExchangedStatusText(dState) && !isExchangeShipmentType(resolvedBostaType || rawBostaPrimaryType, oldType)
          ? 'EXCHANGE'
          : resolvedBostaType || rawBostaPrimaryType;
      const brandName = String(pickCell(raw, undefined, ['brand name', 'business name']) || '').trim();
      const customerName = String(pickCell(raw, undefined, ['consignee name', 'customer name']) || '').trim();
      const dropoffAddress = String(pickCell(raw, undefined, ['dropoff first line', 'address']) || '').trim();
      const dropoffCity = String(pickCell(raw, undefined, ['dropoff city', 'drop off city']) || '').trim();
      const packageDescription = String(pickCell(raw, undefined, ['description', 'package description']) || '').trim();
      const awbPrinted = String(pickCell(raw, undefined, ['awb printed']) || '').trim();
      const whatsappStatus = String(pickCell(raw, undefined, ['whatsapp status']) || '').trim();
      const notesRaw = String(pickCell(raw, undefined, ['notes']) || '').trim();
      const notes = notesRaw && notesRaw !== 'N/A' ? notesRaw : '';
      const hasFlexBool = parseFlexBoolCell(pickCell(raw, undefined, ['has flexship', 'has flex ship']));
      const flexPaidBool = parseFlexBoolCell(
        pickCell(raw, undefined, ['flex ship payment status', 'flexship payment status'])
      );
      const flexValue = parseNumericCell(pickCell(raw, undefined, ['flex ship value', 'flexship value']));
      const opMetaObj = {
        trackingKey: tKey || refKey,
        businessRefKey: refKey,
        deliveryState: dState,
        exceptionReason,
        currentHub,
        expectedReturnDate: expRetDate,
        expectedPickupDate: expPickupDate,
        expectedDeliveryDate: expDeliveryDate,
        scheduledAt,
        pickedUpDate,
        pickedUpEpochSec,
        deliveredAt: delAt,
        createdAt,
        updatedAt,
        forwardAttemptsCount,
        totalAttemptsCount,
        returnAttemptsCount,
        onHoldTrials,
        codAmount: cod,
        onlinePaymentAmount: opOnlineAmt > 0 ? opOnlineAmt : undefined,
        depositAmount: opDepositAmt > 0 ? opDepositAmt : undefined,
        carrierPaymentMethod: opPayMethod || undefined,
        isCarrierOnlinePayment: opIsOnline || undefined,
        pointsCreditsUsed: opPointsUsed > 0 ? opPointsUsed : undefined,
        sheetType: sheetType || oldType,
        oldType,
        brandName,
        customerName,
        phoneRaw: ph,
        dropoffAddress,
        dropoffCity,
        packageDescription,
        awbPrinted,
        whatsappStatus,
        notes,
        hasFlexShip: hasFlexBool === true || flexPaidBool === true || flexValue > 0,
        flexShipPaid: flexPaidBool,
        flexShipValue: flexValue
      };

      const mergeBostaOpType = (
        existing: typeof bostaOpMetaByKey extends Map<string, infer V> ? V : never
      ) => {
        if (!existing.oldType && oldType) existing.oldType = oldType;
        if (
          !isPickAndChooseShipmentType(existing.sheetType, existing.oldType) &&
          isPickAndChooseShipmentType(opMetaObj.sheetType, opMetaObj.oldType)
        ) {
          existing.sheetType = opMetaObj.sheetType || opMetaObj.oldType;
          if (opMetaObj.oldType) existing.oldType = opMetaObj.oldType;
        } else if (
          !isExchangeShipmentType(existing.sheetType, existing.oldType) &&
          isExchangeShipmentType(opMetaObj.sheetType, opMetaObj.oldType)
        ) {
          existing.sheetType = opMetaObj.sheetType || opMetaObj.oldType;
          if (opMetaObj.oldType) existing.oldType = opMetaObj.oldType;
        } else if (
          !isCustomerReturnPickupShipmentType(existing.sheetType, existing.oldType) &&
          isCustomerReturnPickupShipmentType(opMetaObj.sheetType, opMetaObj.oldType)
        ) {
          existing.sheetType = opMetaObj.sheetType || opMetaObj.oldType;
          if (opMetaObj.oldType) existing.oldType = opMetaObj.oldType;
        } else if (isGenericOrRtoShipmentType(existing.sheetType) && !isGenericOrRtoShipmentType(opMetaObj.sheetType)) {
          existing.sheetType = opMetaObj.sheetType;
        } else if (!existing.sheetType && opMetaObj.sheetType) {
          existing.sheetType = opMetaObj.sheetType;
        }
        if (!existing.exceptionReason && opMetaObj.exceptionReason) {
          existing.exceptionReason = opMetaObj.exceptionReason;
        }
        if (!existing.notes && opMetaObj.notes) {
          existing.notes = opMetaObj.notes;
        }
        if (!existing.currentHub && opMetaObj.currentHub) {
          existing.currentHub = opMetaObj.currentHub;
        }
        if (!existing.expectedReturnDate && opMetaObj.expectedReturnDate) {
          existing.expectedReturnDate = opMetaObj.expectedReturnDate;
        }
        if (!existing.expectedDeliveryDate && opMetaObj.expectedDeliveryDate) {
          existing.expectedDeliveryDate = opMetaObj.expectedDeliveryDate;
        }
        if (!existing.expectedPickupDate && opMetaObj.expectedPickupDate) {
          existing.expectedPickupDate = opMetaObj.expectedPickupDate;
        }
        if (!existing.pickedUpDate && opMetaObj.pickedUpDate) {
          existing.pickedUpDate = opMetaObj.pickedUpDate;
          if (!existing.pickedUpEpochSec && opMetaObj.pickedUpEpochSec) {
            existing.pickedUpEpochSec = opMetaObj.pickedUpEpochSec;
          }
        }
        if (!existing.deliveredAt && opMetaObj.deliveredAt) {
          existing.deliveredAt = opMetaObj.deliveredAt;
        }
        if (!existing.packageDescription && opMetaObj.packageDescription) {
          existing.packageDescription = opMetaObj.packageDescription;
        }
        if (!existing.brandName && opMetaObj.brandName) {
          existing.brandName = opMetaObj.brandName;
        }
        if (!existing.customerName && opMetaObj.customerName) {
          existing.customerName = opMetaObj.customerName;
        }
        if (!existing.phoneRaw && opMetaObj.phoneRaw) {
          existing.phoneRaw = opMetaObj.phoneRaw;
        }
        if (!existing.dropoffCity && opMetaObj.dropoffCity) {
          existing.dropoffCity = opMetaObj.dropoffCity;
        }
        if (!existing.dropoffAddress && opMetaObj.dropoffAddress) {
          existing.dropoffAddress = opMetaObj.dropoffAddress;
        }
        if (existing.forwardAttemptsCount < 0 && opMetaObj.forwardAttemptsCount >= 0) {
          existing.forwardAttemptsCount = opMetaObj.forwardAttemptsCount;
        }
        if (opMetaObj.totalAttemptsCount > existing.totalAttemptsCount) {
          existing.totalAttemptsCount = opMetaObj.totalAttemptsCount;
        }
        if (opMetaObj.returnAttemptsCount > existing.returnAttemptsCount) {
          existing.returnAttemptsCount = opMetaObj.returnAttemptsCount;
        }
        if (opMetaObj.onHoldTrials > existing.onHoldTrials) {
          existing.onHoldTrials = opMetaObj.onHoldTrials;
        }
        if (!existing.onlinePaymentAmount && opMetaObj.onlinePaymentAmount) {
          existing.onlinePaymentAmount = opMetaObj.onlinePaymentAmount;
        }
        if (!existing.depositAmount && opMetaObj.depositAmount) {
          existing.depositAmount = opMetaObj.depositAmount;
        }
        if (!existing.carrierPaymentMethod && opMetaObj.carrierPaymentMethod) {
          existing.carrierPaymentMethod = opMetaObj.carrierPaymentMethod;
        }
        if (!existing.isCarrierOnlinePayment && opMetaObj.isCarrierOnlinePayment) {
          existing.isCarrierOnlinePayment = opMetaObj.isCarrierOnlinePayment;
        }
        if (!existing.pointsCreditsUsed && opMetaObj.pointsCreditsUsed) {
          existing.pointsCreditsUsed = opMetaObj.pointsCreditsUsed;
        }
      };

      if (tKey) {
        if (!bostaOrdersByKey.has(tKey)) {
          bostaOrdersByKey.set(tKey, {
            trackingKey: tKey,
            businessRefKey: refKey,
            deliveryState: dState,
            codAmount: cod,
            deliveredAt: delAt,
            phoneRaw: ph
          });
        }
        const existingOp = bostaOpMetaByKey.get(tKey);
        if (!existingOp) {
          bostaOpMetaByKey.set(tKey, opMetaObj);
        } else {
          mergeBostaOpType(existingOp);
        }
      }
      if (refKey && !bostaOrdersByKey.has(refKey)) {
        bostaOrdersByKey.set(refKey, {
          trackingKey: tKey || refKey,
          businessRefKey: refKey,
          deliveryState: dState,
          codAmount: cod,
          deliveredAt: delAt,
          phoneRaw: ph
        });
      }
      if (refKey) {
        const existingRefOp = bostaOpMetaByRef.get(refKey);
        if (!existingRefOp) {
          bostaOpMetaByRef.set(refKey, opMetaObj);
        } else {
          mergeBostaOpType(existingRefOp);
        }
      }
    });
  });

  const bestCashCycleMetaByKey = new Map<
    string,
    { sig: string; score: number; dateStr: string; fileOrder: number }
  >();

  cashCycleFiles.forEach((file, fileIdx) => {
    const fileOrder = cashCycleFiles.length - fileIdx;
    file.rows.forEach(entry => {
      const raw = entry.raw;
      const tKey = normalizeTrackingCode(
        pickCell(raw, mapping.trackingCol, ['order id', 'tracking number', 'tracking', 'waybill'])
      );
      if (!tKey) return;
      const cod = parseNumericCell(pickCell(raw, mapping.grossAmountCol, ['cod', 'cod amount']));
      const onlinePaymentAmount = pickOnlinePaymentCell(raw);
      const depositAmount = pickDepositAmountCell(raw);
      const carrierPayMethod = pickCarrierPaymentMethodCell(raw);
      const isCarrierOnlinePayment =
        onlinePaymentAmount > 0 ||
        depositAmount > 0 ||
        isCarrierOnlinePaymentMethod(carrierPayMethod);
      const pointsCreditsUsed =
        pickBostaCreditsCell(raw) || (pointsDeductedInCreditsByTracking.get(tKey) || 0);
      const fees = Math.abs(
        parseNumericCell(pickCell(raw, mapping.feesAmountCol, ['total fees', 'fees']))
      );
      const shippingFees = Math.abs(
        parseNumericCell(pickCell(raw, undefined, ['shipping fees', 'shipping fee']))
      );
      const { primaryType: ccPrimaryType, oldType: ccOldType, effectiveType: ccEffectiveType } =
        pickShipmentTypeCells(raw);
      const net = parseNumericCell(pickCell(raw, mapping.netAmountCol, ['net value', 'net payout', 'net']));
      const paymentStatus = String(
        pickCell(raw, mapping.paymentStatusCol, ['payment status']) || ''
      ).trim();
      const cashoutId = normalizeTrackingCode(
        pickCell(raw, mapping.cashoutIdCol, ['cash-out id', 'cashout id'])
      );
      const orderStatus = String(
        pickCell(raw, mapping.statusCol, ['order status', 'delivery state', 'status']) || ''
      ).trim();
      const rowDateStr = formatSheetDateCell(
        pickCell(raw, mapping.dateCol, ['paid at', 'completed at', 'delivered at', 'date', 'التاريخ'])
      );
      const isFinalState =
        isExplicitDeliveredStatus(orderStatus) || isReturnedOrUncollectedStatus(orderStatus);
      const score =
        (cashoutId ? 1000 : 0) +
        (isExplicitPaid(paymentStatus) ? 500 : 0) +
        (isFinalState ? 100 : 0) +
        (cod > 0 || onlinePaymentAmount > 0 || depositAmount > 0 || net !== 0 ? 10 : 0);
      const sig = `${file.id}::${entry.sheetName}::${entry.rowIndex}`;

      const prevBest = bestCashCycleMetaByKey.get(tKey);
      const isBetter =
        !prevBest ||
        score > prevBest.score ||
        (score === prevBest.score && rowDateStr > prevBest.dateStr) ||
        (score === prevBest.score && rowDateStr === prevBest.dateStr && fileOrder > prevBest.fileOrder);

      if (isBetter) {
        bestCashCycleMetaByKey.set(tKey, { sig, score, dateStr: rowDateStr, fileOrder });
        cashCyclesByKey.set(tKey, {
          fileName: file.fileName,
          rowIndex: entry.rowIndex,
          cod,
          onlinePaymentAmount,
          depositAmount,
          isCarrierOnlinePayment: isCarrierOnlinePayment || undefined,
          pointsCreditsUsed,
          fees,
          shippingFees,
          net: net || Math.round((cod + onlinePaymentAmount + depositAmount - fees + pointsCreditsUsed) * 100) / 100,
          paymentStatus,
          cashoutId,
          orderStatus,
          orderType: ccEffectiveType || ccPrimaryType,
          oldType: ccOldType
        });
      }
    });
  });

  // Process primary shipment rows (Cash Cycles take financial priority; Bosta Orders / Warehouse catch rows missing from Cash Cycles!)
  const sheetRows: SheetAuditRow[] = [];
  const matchedOrderIdsInSheets = new Set<string>();
  const seenKeysInAudit = new Set<string>();

  // Track Transactions Statement (Category-aware Bosta Ledger: Cash Out, Collection Cycles, Bosta Fees Cycle, Transfer Fees, Compensation, Packing Material, Pickup Fees, Running Balance)
  const cashoutMap = new Map<string, TransactionCashoutEntry>();
  const cashoutByDate = new Map<string, string>();
  const orphanTransferFees: Array<{
    file: UploadedSheetFile;
    rowIndex: number;
    dateStr: string;
    feeAmt: number;
  }> = [];
  const ledgerRows: TransactionLedgerRow[] = [];
  let currentWalletBalance: number | null = null;
  let totalCollectionCycles = 0;
  let totalBostaFeesCycles = 0;
  let totalCashouts = 0;
  let totalTransferFees = 0;
  let totalCompensations = 0;
  let packingMaterialNet = 0;
  let pickupFeesTotal = 0;
  let adjustmentsTotal = 0;

  const isPackingCat = (low: string) =>
    low.includes('packing') ||
    low.includes('packaging') ||
    low.includes('flyer') ||
    low.includes('تغليف');
  const isPackingRefundCat = (low: string) =>
    isPackingCat(low) && (low.includes('refund') || low.includes('استرداد'));
  const isPickupCat = (low: string) =>
    low.includes('pickup') || low.includes('بيك اب') || low.includes('بيك أب');
  const isCompensationCat = (low: string) =>
    low.includes('compensation') || low.includes('تعويض');

  const translateTxCategory = (cat: string): string => {
    const low = cat.toLowerCase();
    if (low.includes('cash collection cycle')) return 'دورة تحصيل كاش';
    if (low.includes('bosta fees cycle')) return 'دورة مصاريف بوسطة';
    if (low === 'cash out' || low.includes('cash out')) return 'تحويل بنكي (Cash Out)';
    if (low.includes('transfer fee')) return 'رسوم تحويل بنكي';
    if (isCompensationCat(low)) return 'تعويض شحنة';
    if (isPackingRefundCat(low)) {
      return 'استرداد مستلزمات تغليف';
    }
    if (isPackingCat(low)) {
      return 'خصم مستلزمات تغليف';
    }
    if (isPickupCat(low)) return 'رسوم بيك أب';
    if (low.includes('balance adjustment') || low.includes('تسوية')) return 'تسوية رصيد';
    return cat || 'حركة مالية';
  };

  type OrphanTxAdjKind = 'packing' | 'pickup' | 'compensation' | 'adjustment';
  interface OrphanTxAdjustment {
    kind: OrphanTxAdjKind;
    amount: number;
    dateStr: string;
    rowIndex: number;
    ledgerRow: TransactionLedgerRow;
    assigned: boolean;
  }
  const orphanLedgerAdjustments: OrphanTxAdjustment[] = [];

  const ensureCashoutEntry = (
    idKey: string,
    file: UploadedSheetFile,
    rowIndex: number,
    dateStr: string
  ): TransactionCashoutEntry => {
    const existing = cashoutMap.get(idKey);
    if (existing) return existing;
    const created: TransactionCashoutEntry = {
      id: `${file.id}_tx_${idKey}_${rowIndex}`,
      fileName: file.fileName,
      rowIndex,
      cashoutId: idKey,
      date: dateStr,
      cashoutAmount: 0,
      transferFees: 0,
      balanceBeforeCashout: null,
      balanceAfterCashout: null,
      collectionCycleAmount: 0,
      bostaFeesCycleAmount: 0,
      linkedOrderCount: 0,
      linkedDeliveredCount: 0,
      linkedReturnedCount: 0,
      linkedGrossTotal: 0,
      linkedFeesTotal: 0,
      linkedNetTotal: 0,
      linkedAdjustmentsTotal: 0,
      linkedCompensationsTotal: 0,
      linkedPackingTotal: 0,
      linkedPickupTotal: 0,
      linkedAdjustmentItems: [],
      bankVariance: 0,
      isUnlinkedGeneralPayout: false
    };
    cashoutMap.set(idKey, created);
    return created;
  };

  const pushLinkedAdjustmentItem = (
    tx: TransactionCashoutEntry,
    kind: OrphanTxAdjKind,
    ledgerRow: TransactionLedgerRow
  ) => {
    if (!tx.linkedAdjustmentItems) tx.linkedAdjustmentItems = [];
    if (tx.linkedAdjustmentItems.some(x => x.id === ledgerRow.id)) return;
    tx.linkedAdjustmentItems.push({
      id: ledgerRow.id,
      kind,
      transactionId: ledgerRow.transactionId,
      orderRef: ledgerRow.orderRef,
      date: ledgerRow.date,
      amount: ledgerRow.amount,
      category: ledgerRow.category,
      categoryAr: ledgerRow.categoryAr,
      description: ledgerRow.description
    });
  };

  const seenTxKeys = new Set<string>();
  transactionFiles.forEach(file => {
    file.rows.forEach(entry => {
      const raw = entry.raw;
      const categoryStr = String(pickCell(raw, undefined, ['category', 'النوع', 'الفئة']) || '').trim();
      const catLow = categoryStr.toLowerCase().replace(/\s+/g, ' ');
      const txId = normalizeTrackingCode(
        pickCell(raw, undefined, ['transactions id', 'transaction id', 'المعرف'])
      );
      const amountVal = parseNumericCell(pickCell(raw, undefined, ['amount', 'القيمة', 'المبلغ']));
      const balanceRaw = pickCell(raw, undefined, ['balance', 'الرصيد']);
      const hasBalance = String(balanceRaw ?? '').trim() !== '';
      const balanceVal = hasBalance ? parseNumericCell(balanceRaw) : null;

      const refCashoutId = normalizeTrackingCode(
        pickCell(raw, undefined, ['cashout id', 'cash-out id', 'remittance id'])
      );
      const refCashoutAmt = Math.abs(
        parseNumericCell(pickCell(raw, undefined, ['cashout amount', 'cash out amount']))
      );
      const dateStr = formatSheetDateCell(
        pickCell(raw, undefined, ['date', 'cashout date', 'created at', 'التاريخ'])
      );
      const cashoutDateStr = formatSheetDateCell(pickCell(raw, undefined, ['cashout date']));
      const explicitOrderRef = normalizeTrackingCode(
        pickCell(raw, undefined, [
          'order id',
          'order_id',
          'order number',
          'order_number',
          'packing order id',
          'packaging order id',
          'request id',
          'tracking number',
          'tracking_number',
          'reference',
          'reference id',
          'business reference',
          'رقم الطلب',
          'رقم البوليصة',
          'المرجع'
        ])
      );
      const txDesc = String(
        pickCell(raw, undefined, [
          'description',
          'details',
          'note',
          'notes',
          'sub category',
          'sub_category',
          'التفاصيل',
          'البيان',
          'ملاحظات'
        ]) || ''
      ).trim();
      let extractedOrderRef = explicitOrderRef;
      if (!extractedOrderRef && txDesc) {
        const refMatch = txDesc.match(
          /(?:order|tracking|request|ref|#|طلب|بوليصة)\s*[:#-]?\s*([A-Za-z0-9-]{4,})/i
        );
        if (refMatch?.[1]) {
          extractedOrderRef = normalizeTrackingCode(refMatch[1]);
        }
      }

      const txDedupeKey = txId
        ? `${txId}|${catLow}|${amountVal}`
        : `${dateStr}|${catLow}|${amountVal}|${balanceVal ?? ''}`;
      if (seenTxKeys.has(txDedupeKey)) return;
      seenTxKeys.add(txDedupeKey);

      const createdLedgerRow: TransactionLedgerRow = {
        id: `${file.id}_ledger_${entry.rowIndex}`,
        fileName: file.fileName,
        rowIndex: entry.rowIndex,
        transactionId: txId || `ROW_${entry.rowIndex}`,
        orderRef: extractedOrderRef || undefined,
        description: txDesc || undefined,
        date: dateStr,
        category: categoryStr,
        categoryAr: translateTxCategory(categoryStr),
        amount: amountVal,
        balance: balanceVal,
        cashoutId:
          refCashoutId || (catLow.includes('cash out') && txId ? txId : undefined),
        cashoutDate: cashoutDateStr || undefined,
        cashoutAmount: refCashoutAmt > 0 ? refCashoutAmt : undefined
      };
      ledgerRows.push(createdLedgerRow);

      if (catLow.includes('cash collection cycle')) {
        totalCollectionCycles += amountVal;
        if (refCashoutId) {
          const item = ensureCashoutEntry(refCashoutId, file, entry.rowIndex, dateStr);
          item.collectionCycleAmount =
            Math.round((item.collectionCycleAmount + amountVal) * 100) / 100;
        }
      } else if (catLow.includes('bosta fees cycle')) {
        totalBostaFeesCycles += Math.abs(amountVal);
        if (refCashoutId) {
          const item = ensureCashoutEntry(refCashoutId, file, entry.rowIndex, dateStr);
          item.bostaFeesCycleAmount =
            Math.round((item.bostaFeesCycleAmount + Math.abs(amountVal)) * 100) / 100;
        }
      } else if (catLow === 'cash out' || catLow.includes('cash out')) {
        const cashId = refCashoutId || txId || `TX_${entry.rowIndex}`;
        const outAmt = refCashoutAmt > 0 ? refCashoutAmt : Math.abs(amountVal);
        const item = ensureCashoutEntry(cashId, file, entry.rowIndex, dateStr);
        if (item.cashoutAmount === 0) {
          totalCashouts += outAmt;
          item.cashoutAmount = Math.round(outAmt * 100) / 100;
        }
        if (balanceVal !== null && item.balanceAfterCashout === null) {
          item.balanceAfterCashout = balanceVal;
          item.balanceBeforeCashout = Math.round((balanceVal + item.cashoutAmount) * 100) / 100;
        }
        if (!item.date && dateStr) item.date = dateStr;
        if (dateStr) cashoutByDate.set(dateStr, cashId);
      } else if (catLow.includes('transfer fee')) {
        const feeAmt = Math.abs(amountVal);
        totalTransferFees += feeAmt;
        if (refCashoutId) {
          const item = ensureCashoutEntry(refCashoutId, file, entry.rowIndex, dateStr);
          item.transferFees = Math.round((item.transferFees + feeAmt) * 100) / 100;
          if (item.cashoutAmount === 0 && refCashoutAmt > 0) {
            item.cashoutAmount = Math.round(refCashoutAmt * 100) / 100;
          }
        } else if (dateStr) {
          orphanTransferFees.push({ file, rowIndex: entry.rowIndex, dateStr, feeAmt });
        }
      } else if (catLow.includes('balance adjustment') || catLow.includes('تسوية')) {
        if (amountVal === -25) {
          totalTransferFees += 25;
          if (refCashoutId) {
            const item = ensureCashoutEntry(refCashoutId, file, entry.rowIndex, dateStr);
            item.transferFees = Math.round((item.transferFees + 25) * 100) / 100;
          } else if (dateStr) {
            orphanTransferFees.push({ file, rowIndex: entry.rowIndex, dateStr, feeAmt: 25 });
          }
        } else {
          adjustmentsTotal += amountVal;
          if (refCashoutId) {
            const item = ensureCashoutEntry(refCashoutId, file, entry.rowIndex, dateStr);
            item.linkedAdjustmentsTotal =
              Math.round((item.linkedAdjustmentsTotal + amountVal) * 100) / 100;
            pushLinkedAdjustmentItem(item, 'adjustment', createdLedgerRow);
          } else if (amountVal !== 0) {
            orphanLedgerAdjustments.push({
              kind: 'adjustment',
              amount: amountVal,
              dateStr,
              rowIndex: entry.rowIndex,
              ledgerRow: createdLedgerRow,
              assigned: false
            });
          }
        }
      } else if (isCompensationCat(catLow)) {
        totalCompensations += amountVal;
        if (refCashoutId) {
          const item = ensureCashoutEntry(refCashoutId, file, entry.rowIndex, dateStr);
          item.linkedCompensationsTotal =
            Math.round((item.linkedCompensationsTotal + amountVal) * 100) / 100;
          item.linkedAdjustmentsTotal =
            Math.round((item.linkedAdjustmentsTotal + amountVal) * 100) / 100;
          pushLinkedAdjustmentItem(item, 'compensation', createdLedgerRow);
        } else if (amountVal !== 0) {
          orphanLedgerAdjustments.push({
            kind: 'compensation',
            amount: amountVal,
            dateStr,
            rowIndex: entry.rowIndex,
            ledgerRow: createdLedgerRow,
            assigned: false
          });
        }
      } else if (isPackingCat(catLow)) {
        packingMaterialNet += amountVal;
        if (refCashoutId) {
          const item = ensureCashoutEntry(refCashoutId, file, entry.rowIndex, dateStr);
          item.linkedPackingTotal =
            Math.round((item.linkedPackingTotal + amountVal) * 100) / 100;
          item.linkedAdjustmentsTotal =
            Math.round((item.linkedAdjustmentsTotal + amountVal) * 100) / 100;
          pushLinkedAdjustmentItem(item, 'packing', createdLedgerRow);
        } else if (amountVal !== 0) {
          orphanLedgerAdjustments.push({
            kind: 'packing',
            amount: amountVal,
            dateStr,
            rowIndex: entry.rowIndex,
            ledgerRow: createdLedgerRow,
            assigned: false
          });
        }
      } else if (isPickupCat(catLow)) {
        pickupFeesTotal += Math.abs(amountVal);
        if (refCashoutId) {
          const item = ensureCashoutEntry(refCashoutId, file, entry.rowIndex, dateStr);
          item.linkedPickupTotal =
            Math.round((item.linkedPickupTotal + amountVal) * 100) / 100;
          item.linkedAdjustmentsTotal =
            Math.round((item.linkedAdjustmentsTotal + amountVal) * 100) / 100;
          pushLinkedAdjustmentItem(item, 'pickup', createdLedgerRow);
        } else if (amountVal !== 0) {
          orphanLedgerAdjustments.push({
            kind: 'pickup',
            amount: amountVal,
            dateStr,
            rowIndex: entry.rowIndex,
            ledgerRow: createdLedgerRow,
            assigned: false
          });
        }
      } else if (refCashoutId && refCashoutAmt > 0) {
        const item = ensureCashoutEntry(refCashoutId, file, entry.rowIndex, dateStr);
        if (item.cashoutAmount === 0) {
          item.cashoutAmount = Math.round(refCashoutAmt * 100) / 100;
          totalCashouts += refCashoutAmt;
        }
      }
    });
  });

  // Match date-based orphan transfer fees (like older Bosta statements where Cashout ID was blank)
  orphanTransferFees.forEach(tf => {
    const matchedCashId = cashoutByDate.get(tf.dateStr);
    if (matchedCashId) {
      const entry = cashoutMap.get(matchedCashId);
      if (entry && entry.transferFees === 0) {
        entry.transferFees = Math.round((entry.transferFees + tf.feeAmt) * 100) / 100;
      }
    }
  });

  const transactionsEntries = Array.from(cashoutMap.values());
  totalCashouts = Math.round(transactionsEntries.reduce((s, e) => s + e.cashoutAmount, 0) * 100) / 100;
  const hasGeneralTransactionsCashout = transactionsEntries.some(e => e.cashoutAmount > 0);

  // Order of processing: Cash Cycles winners first (Paid/Newest wins), then superseded Cash Cycles, then Bosta Orders (newest-first), then Warehouse Orders
  interface AuditPassItem {
    file: UploadedSheetFile;
    rows: UploadedSheetFile['rows'];
    isSupersededPass: boolean;
  }

  const cashCycleWinnerPasses: AuditPassItem[] = [];
  const cashCycleSupersededPasses: AuditPassItem[] = [];

  cashCycleFiles.forEach(file => {
    const winnerRows: UploadedSheetFile['rows'] = [];
    const supersededRows: UploadedSheetFile['rows'] = [];
    file.rows.forEach(entry => {
      const tKey = normalizeTrackingCode(
        pickCell(entry.raw, mapping.trackingCol, ['order id', 'tracking number', 'tracking', 'waybill'])
      );
      if (!tKey) {
        winnerRows.push(entry);
        return;
      }
      const sig = `${file.id}::${entry.sheetName}::${entry.rowIndex}`;
      const best = bestCashCycleMetaByKey.get(tKey);
      if (!best || best.sig === sig) {
        winnerRows.push(entry);
      } else {
        supersededRows.push(entry);
      }
    });
    if (winnerRows.length > 0) {
      cashCycleWinnerPasses.push({ file, rows: winnerRows, isSupersededPass: false });
    }
    if (supersededRows.length > 0) {
      cashCycleSupersededPasses.push({ file, rows: supersededRows, isSupersededPass: true });
    }
  });

  const auditPassesOrder: AuditPassItem[] = [
    ...cashCycleWinnerPasses,
    ...cashCycleSupersededPasses,
    ...bostaOrderFiles.map(file => ({ file, rows: file.rows, isSupersededPass: false })),
    ...warehouseFiles.map(file => ({ file, rows: file.rows, isSupersededPass: false }))
  ];

  // Cross-sheet baseline when matchWithStoreOrders === false (and fallback type metadata from warehouse_orders)
  const crossSheetWarehouseMap = new Map<
    string,
    { gross: number; tracking: string; phone: string; sheetType?: string; oldType?: string }
  >();
  warehouseFiles.forEach(wf => {
    wf.rows.forEach(entry => {
      const t = normalizeTrackingCode(
        pickCell(entry.raw, mapping.trackingCol, ['tracking', 'waybill', 'رقم الشحنة', 'رقم الأوردر'])
      );
      const refT = normalizeTrackingCode(
        pickCell(entry.raw, mapping.businessRefCol, ['business reference number', 'business reference', 'order reference'])
      );
      const g = parseNumericCell(
        pickCell(entry.raw, mapping.grossAmountCol, ['cod', 'المبلغ', 'التحصيل', 'قيمة الأوردر'])
      );
      const ph = normalizePhoneKey(pickCell(entry.raw, mapping.phoneCol, ['phone', 'الهاتف']));
      const whTypes = pickShipmentTypeCells(entry.raw);
      const info = {
        gross: g,
        tracking: t || refT,
        phone: ph,
        sheetType: whTypes.effectiveType || whTypes.primaryType || undefined,
        oldType: whTypes.oldType || undefined
      };
      if (t && !crossSheetWarehouseMap.has(t)) crossSheetWarehouseMap.set(t, info);
      if (refT && !crossSheetWarehouseMap.has(refT)) crossSheetWarehouseMap.set(refT, info);
    });
  });

  // Prevent identical rows from overlapping uploaded files (e.g. CSV + XLSX exports) from creating false duplicates or 2x cashout sums
  const seenCrossFileRows = new Map<string, string>();

  auditPassesOrder.forEach(({ file, rows: passRows, isSupersededPass }) => {
    passRows.forEach(entry => {
      const raw = entry.raw;
      const trackingRaw = pickCell(raw, mapping.trackingCol, [
        'tracking number',
        'order id',
        'tracking',
        'waybill',
        'بوليصة',
        'رقم الشحنة'
      ]);
      const trackingKey = normalizeTrackingCode(trackingRaw);
      const businessRefKey = normalizeTrackingCode(
        pickCell(raw, mapping.businessRefCol, [
          'business reference number',
          'business reference',
          'order reference'
        ])
      );
      const phoneRaw = normalizePhoneKey(
        pickCell(raw, mapping.phoneCol, ['consignee phone', 'phone', 'الهاتف', 'موبايل'])
      );
      if (!trackingKey && !businessRefKey && !phoneRaw) return;

      // Avoid double-listing a Bosta Orders row if the exact same tracking already came from Cash Cycles
      if (
        file.role === 'bosta_orders' &&
        trackingKey &&
        cashCyclesByKey.has(trackingKey)
      ) {
        return;
      }
      // Avoid double-listing a Warehouse Orders row if it already appeared in Cash Cycles or Bosta Orders
      if (
        file.role === 'warehouse_orders' &&
        ((trackingKey && (cashCyclesByKey.has(trackingKey) || bostaOrdersByKey.has(trackingKey))) ||
          (businessRefKey && (cashCyclesByKey.has(businessRefKey) || bostaOrdersByKey.has(businessRefKey))))
      ) {
        return;
      }

      const customerName = String(
        pickCell(raw, undefined, ['consignee name', 'customer name', 'اسم العميل', 'العميل']) || ''
      ).trim();
      const brandName = String(
        pickCell(raw, undefined, ['brand name', 'business name', 'البراند', 'اسم المتجر']) || ''
      ).trim();
      const pickupCity = String(
        pickCell(raw, undefined, ['pickup city', 'مدينة الاستلام']) || ''
      ).trim();
      const dropoffCity = String(
        pickCell(raw, undefined, ['dropoff city', 'drop off city', 'المدينة', 'المحافظة']) || ''
      ).trim();
      const opRowMeta =
        (trackingKey ? bostaOpMetaByKey.get(trackingKey) : undefined) ||
        (businessRefKey ? bostaOpMetaByRef.get(businessRefKey) : undefined);
      const dropoffAddress = String(
        pickCell(raw, undefined, ['dropoff first line', 'address', 'العنوان']) || opRowMeta?.dropoffAddress || ''
      ).trim();
      const packageDescription = String(
        pickCell(raw, undefined, ['package description', 'description', 'المنتجات', 'الوصف']) || ''
      ).trim();
      const { primaryType: rawRowType, oldType: rawRowOldType, effectiveType: directSheetType } =
        pickShipmentTypeCells(raw);
      const sheetType = directSheetType;
      const currentHub = String(
        pickCell(raw, undefined, ['current hub', 'الفرع الحالي', 'المحطة']) || opRowMeta?.currentHub || ''
      ).trim();
      const exceptionReason = String(
        pickExceptionReasonCell(raw) || opRowMeta?.exceptionReason || ''
      ).trim();
      const attemptsCount = parseNumericCell(
        pickCell(raw, undefined, ['number of attempts', 'forward attempts count', 'عدد المحاولات'])
      );
      const returnAttemptsCount = opRowMeta
        ? opRowMeta.returnAttemptsCount
        : parseNumericCell(pickCell(raw, undefined, ['return attempts count']));
      const awbPrinted = String(
        pickCell(raw, undefined, ['awb printed']) || opRowMeta?.awbPrinted || ''
      ).trim();
      const whatsappStatus = String(
        pickCell(raw, undefined, ['whatsapp status']) || opRowMeta?.whatsappStatus || ''
      ).trim();
      const rowNotesRaw = String(pickCell(raw, undefined, ['notes']) || opRowMeta?.notes || '').trim();
      const rowNotes = rowNotesRaw && rowNotesRaw !== 'N/A' ? rowNotesRaw : '';
      const hasFlexShipDirect = parseFlexBoolCell(
        pickCell(raw, undefined, ['has flexship', 'has flex ship'])
      );
      const flexShipPaidDirect = parseFlexBoolCell(
        pickCell(raw, undefined, ['flex ship payment status', 'flexship payment status'])
      );
      const flexShipValueDirect = parseNumericCell(
        pickCell(raw, undefined, ['flex ship value', 'flexship value'])
      );

      // Detailed fee breakdown from Cash Cycles
      const shippingFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['shipping fees'])));
      const insuranceFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['insurance fees'])));
      const vatFee = Math.abs(parseNumericCell(pickCell(raw, undefined, ['vat'])));
      const openingPackageFees = Math.abs(
        parseNumericCell(pickCell(raw, undefined, ['opening package fees']))
      );
      const collectionFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['collection fees'])));
      const nextDayFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['next day transfer fees'])));
      const posFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['pos fees'])));
      const codFeesCell = Math.abs(parseNumericCell(pickCell(raw, undefined, ['cod fees'])));
      const fulfillmentFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['fulfillment fees'])));
      const testingFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['testing package fees'])));
      const flexShipFees = Math.abs(
        parseNumericCell(pickCell(raw, undefined, ['flex ship fees', 'flexship fees']))
      );
      const depositFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['deposit fees'])));
      const onlinePaymentFees = pickOnlinePaymentFeesCell(raw);
      const rawOnlineAmt = pickOnlinePaymentCell(raw);
      const rawDepositAmt = pickDepositAmountCell(raw);
      const carrierPaymentMethodRaw =
        pickCarrierPaymentMethodCell(raw) || opRowMeta?.carrierPaymentMethod || '';
      const rawRowPointsCredits = pickBostaCreditsCell(raw);
      const ledgerPointsCredits =
        (trackingKey ? pointsDeductedInCreditsByTracking.get(trackingKey) || 0 : 0) ||
        (businessRefKey ? pointsDeductedInCreditsByTracking.get(businessRefKey) || 0 : 0) ||
        (opRowMeta?.pointsCreditsUsed || 0);
      const flexShipAmount = parseNumericCell(
        pickCell(raw, undefined, ['flex ship amount', 'flexship amount'])
      );
      const resolvedFlexShipValue =
        flexShipValueDirect > 0
          ? flexShipValueDirect
          : opRowMeta?.flexShipValue && opRowMeta.flexShipValue > 0
          ? opRowMeta.flexShipValue
          : Math.abs(flexShipAmount) > 0
          ? Math.abs(flexShipAmount)
          : 0;
      const resolvedFlexShipPaid =
        flexShipPaidDirect !== undefined
          ? flexShipPaidDirect
          : opRowMeta?.flexShipPaid !== undefined
          ? opRowMeta.flexShipPaid
          : flexShipAmount > 0
          ? true
          : undefined;
      const resolvedHasFlexShip =
        hasFlexShipDirect === true ||
        opRowMeta?.hasFlexShip === true ||
        resolvedFlexShipPaid === true ||
        resolvedFlexShipValue > 0 ||
        Math.abs(flexShipAmount) > 0 ||
        flexShipFees > 0
          ? true
          : hasFlexShipDirect === false || opRowMeta?.hasFlexShip === false
          ? false
          : undefined;
      const nonPointsDiscounts =
        Math.abs(parseNumericCell(pickCell(raw, undefined, ['0 cod discount']))) +
        Math.abs(parseNumericCell(pickCell(raw, undefined, ['promotion discount']))) +
        Math.abs(parseNumericCell(pickCell(raw, undefined, ['bundle discount'])));
      const explicitSheetPointsCredits =
        rawRowPointsCredits > 0 ? rawRowPointsCredits : ledgerPointsCredits;
      const otherFees =
        Math.round(
          (collectionFees +
            nextDayFees +
            posFees +
            codFeesCell +
            fulfillmentFees +
            testingFees +
            flexShipFees +
            depositFees +
            onlinePaymentFees) *
            100
        ) / 100;

      const sheetStatus = String(
        pickCell(raw, mapping.statusCol, ['delivery state', 'order status', 'status', 'الحالة']) || ''
      ).trim();
      const sheetPaymentStatus = String(
        pickCell(raw, mapping.paymentStatusCol, ['payment status', 'حالة الدفع'], ['flex']) || ''
      ).trim();
      const sheetCashoutId = normalizeTrackingCode(
        pickCell(raw, mapping.cashoutIdCol, ['cash-out id', 'cashout id', 'رقم التحويل'])
      );
      const sheetDeliveredAt = formatSheetDateCell(
        pickCell(raw, mapping.deliveredAtCol, ['delivered at', 'confirmed delivery at', 'confirmed at', 'completed at'])
      );
      const sheetConfirmedAt = formatSheetDateCell(
        pickCell(raw, undefined, ['confirmed at', 'confirmed delivery at', 'delivered at', 'completed at'])
      );
      const sheetPaidAt = formatSheetDateCell(
        pickCell(raw, undefined, ['paid at', 'payout date', 'settlement date'])
      );
      const sheetDate = formatSheetDateCell(
        pickCell(raw, mapping.dateCol, ['paid at', 'completed at', 'delivered at', 'date', 'التاريخ'])
      );
      let payoutLagDays: number | undefined;
      if (sheetConfirmedAt && sheetPaidAt && /^\d{4}-\d{2}-\d{2}$/.test(sheetConfirmedAt) && /^\d{4}-\d{2}-\d{2}$/.test(sheetPaidAt)) {
        const cMs = Date.parse(`${sheetConfirmedAt}T00:00:00Z`);
        const pMs = Date.parse(`${sheetPaidAt}T00:00:00Z`);
        if (Number.isFinite(cMs) && Number.isFinite(pMs)) {
          payoutLagDays = Math.max(0, Math.round((pMs - cMs) / 86400000));
        }
      }

      let sheetGrossAmount = 0;
      let sheetFeesAmount = 0;
      let sheetNetPayout = 0;

      const baseOnlineAmt = Math.max(0, rawOnlineAmt, opRowMeta?.onlinePaymentAmount || 0);
      const baseDepositAmt = Math.max(0, rawDepositAmt, opRowMeta?.depositAmount || 0);

      if (mapping.amountMode === 'net_payout') {
        sheetNetPayout = parseNumericCell(
          pickCell(raw, mapping.netAmountCol, ['net value', 'net payout', 'net', 'صافي'])
        );
        sheetFeesAmount = Math.abs(
          parseNumericCell(pickCell(raw, mapping.feesAmountCol, ['total fees', 'fees', 'شحن']))
        );
        const explicitGross = parseNumericCell(
          pickCell(raw, mapping.grossAmountCol, ['cod amount', 'cod', 'gross'])
        );
        sheetGrossAmount =
          mapping.grossAmountCol && mapping.grossAmountCol !== mapping.netAmountCol && explicitGross > 0
            ? explicitGross
            : Math.round((sheetNetPayout + sheetFeesAmount) * 100) / 100;
      } else if (mapping.amountMode === 'gross_and_fees') {
        sheetGrossAmount = parseNumericCell(
          pickCell(raw, mapping.grossAmountCol, ['cod amount', 'cod', 'التحصيل', 'المبلغ'])
        );
        const primaryFee = Math.abs(
          parseNumericCell(pickCell(raw, mapping.feesAmountCol, ['total fees', 'fees', 'مصاريف الشحن', 'شحن']))
        );
        const extraCodFee = mapping.codFeeCol
          ? Math.abs(parseNumericCell(raw[mapping.codFeeCol]))
          : 0;
        sheetFeesAmount = Math.round((primaryFee + extraCodFee) * 100) / 100;
        const explicitNet = parseNumericCell(
          pickCell(raw, mapping.netAmountCol, ['net value', 'net payout', 'صافي'])
        );
        sheetNetPayout =
          mapping.netAmountCol &&
          mapping.netAmountCol !== mapping.grossAmountCol &&
          (explicitNet !== 0 || file.role === 'cash_cycles')
            ? explicitNet
            : Math.round(
                (sheetGrossAmount +
                  baseOnlineAmt +
                  baseDepositAmt -
                  sheetFeesAmount +
                  explicitSheetPointsCredits) *
                  100
              ) / 100;
      } else {
        sheetGrossAmount = parseNumericCell(
          pickCell(raw, mapping.grossAmountCol, ['cod amount', 'cod', 'المبلغ'])
        );
        sheetNetPayout = sheetGrossAmount || baseOnlineAmt;
      }

      if (
        !trackingKey &&
        !businessRefKey &&
        sheetNetPayout === 0 &&
        sheetGrossAmount === 0 &&
        baseOnlineAmt === 0 &&
        baseDepositAmt === 0
      ) {
        return;
      }

      // Resolve Online Payment amount & flag (handles explicit Online Payment column, Payment Method = Online/Card/POS, or Cash Cycles Delivered with COD=0 and positive Net Payout)
      const isOnlineByMethod =
        isCarrierOnlinePaymentMethod(carrierPaymentMethodRaw) ||
        Boolean(opRowMeta?.isCarrierOnlinePayment);
      const isDeliveredStatusPrelim =
        isExplicitDeliveredStatus(sheetStatus) && !isReturnedOrUncollectedStatus(sheetStatus);
      const prelimDiscountsTotal = nonPointsDiscounts + explicitSheetPointsCredits;
      const inferredOnlineFromPositiveNet =
        baseOnlineAmt === 0 &&
        baseDepositAmt === 0 &&
        sheetGrossAmount === 0 &&
        isDeliveredStatusPrelim &&
        sheetNetPayout > 20 &&
        Math.round((sheetNetPayout + sheetFeesAmount - flexShipAmount - prelimDiscountsTotal) * 100) / 100 > 20
          ? Math.round((sheetNetPayout + sheetFeesAmount - flexShipAmount - prelimDiscountsTotal) * 100) / 100
          : 0;
      const onlinePaymentAmount =
        baseOnlineAmt > 0
          ? baseOnlineAmt
          : inferredOnlineFromPositiveNet > 0
          ? inferredOnlineFromPositiveNet
          : isOnlineByMethod && sheetGrossAmount > 0
          ? sheetGrossAmount
          : 0;
      const depositAmount = baseDepositAmt;
      const isCarrierOnlinePayment =
        onlinePaymentAmount > 0 || depositAmount > 0 || isOnlineByMethod;
      const extraOnlineOverCod =
        baseOnlineAmt > 0 || inferredOnlineFromPositiveNet > 0
          ? onlinePaymentAmount
          : 0;
      const totalCustomerCollected =
        Math.round((sheetGrossAmount + extraOnlineOverCod + depositAmount) * 100) / 100;

      const crossFileKey = `${file.role}|${trackingKey || businessRefKey || phoneRaw}|${sheetCashoutId}|${sheetNetPayout}|${totalCustomerCollected}|${sheetStatus.toLowerCase()}`;
      const prevFileId = seenCrossFileRows.get(crossFileKey);
      if (prevFileId && prevFileId !== file.id) {
        return;
      }
      if (!prevFileId) seenCrossFileRows.set(crossFileKey, file.id);

      // Match Order (when matchWithStoreOrders === true)
      let matchedOrder: Order | null = null;
      let matchedBy: SheetAuditRow['matchedBy'];
      let suggestedOrderMatch: SheetAuditRow['suggestedOrderMatch'];
      let expectation: OrderCodExpectation | null = null;

      const parseOrderDateMs = (dStr?: string): number | null => {
        if (!dStr) return null;
        const t = Date.parse(String(dStr).slice(0, 10));
        return Number.isFinite(t) ? t : null;
      };
      const rowRefDateMs = parseOrderDateMs(sheetDeliveredAt || sheetDate || sheetPaidAt);

      if (matchWithStoreOrders) {
        const rowManualKey = `${file.id}_${entry.sheetName}_${entry.rowIndex}`;
        const manualOrderId = manualMatches[rowManualKey] || (trackingKey ? manualMatches[trackingKey] : '');
        if (manualOrderId) {
          const foundManual = orders.find(o => o.id === manualOrderId);
          if (foundManual) {
            matchedOrder = foundManual;
            matchedBy = 'order_number';
          }
        }

        if (!matchedOrder && trackingKey && waybillMap.has(trackingKey)) {
          matchedOrder = waybillMap.get(trackingKey)!;
          matchedBy = 'waybill';
        } else if (!matchedOrder && trackingKey && orderNumberMap.has(trackingKey)) {
          matchedOrder = orderNumberMap.get(trackingKey)!;
          matchedBy = 'order_number';
        } else if (!matchedOrder && businessRefKey && orderNumberMap.has(businessRefKey)) {
          matchedOrder = orderNumberMap.get(businessRefKey)!;
          matchedBy = 'order_number';
        } else if (!matchedOrder && businessRefKey && waybillMap.has(businessRefKey)) {
          matchedOrder = waybillMap.get(businessRefKey)!;
          matchedBy = 'waybill';
        }

        if (!matchedOrder && phoneRaw) {
          const candidates = (phoneOrdersMap.get(phoneRaw) || []).filter(
            c => !matchedOrderIdsInSheets.has(c.id)
          );
          const allPhoneCandidates = candidates.length > 0 ? candidates : phoneOrdersMap.get(phoneRaw) || [];
          const targetAmt = totalCustomerCollected || sheetNetPayout;

          if (allPhoneCandidates.length === 1) {
            const single = allPhoneCandidates[0];
            const exp = expectationsByOrderId.get(single.id);
            const amtClose =
              !exp ||
              targetAmt <= 0 ||
              Math.abs(exp.expectedGrossCod - targetAmt) <= Math.max(toleranceEgp, 35) ||
              Math.abs(exp.expectedCarrierBankNet - sheetNetPayout) <= Math.max(toleranceEgp, 35) ||
              Math.abs(exp.expectedNetPayout - sheetNetPayout) <= Math.max(toleranceEgp, 35);
            if (amtClose) {
              matchedOrder = single;
              matchedBy = 'phone_amount';
            } else {
              suggestedOrderMatch = {
                orderId: single.id,
                orderNumber: single.orderNumber || single.id,
                customerName: single.customerName || '',
                phone: single.customerPhone || '',
                date: String(single.date || single.createdAt || '').slice(0, 10),
                expectedGrossCod: exp?.expectedGrossCod || 0,
                reason: 'تطابق رقم هاتف العميل (مع فرق في مبلغ التحصيل)',
                confidence: 'high'
              };
            }
          } else if (allPhoneCandidates.length > 1) {
            // Rank by exact amount first, then closest date within ±14 days
            const scored = allPhoneCandidates
              .map(c => {
                const exp = expectationsByOrderId.get(c.id);
                const grossDiff = exp ? Math.abs(exp.expectedGrossCod - targetAmt) : 99999;
                const bankNetDiff = exp ? Math.abs(exp.expectedCarrierBankNet - sheetNetPayout) : 99999;
                const netDiff = exp ? Math.abs(exp.expectedNetPayout - sheetNetPayout) : 99999;
                const bestAmtDiff = Math.min(grossDiff, bankNetDiff, netDiff);
                const oMs = parseOrderDateMs(c.date || c.createdAt);
                const daysDiff =
                  rowRefDateMs !== null && oMs !== null
                    ? Math.abs(Math.round((rowRefDateMs - oMs) / 86400000))
                    : 7;
                return { c, exp, bestAmtDiff, daysDiff };
              })
              .sort((a, b) => {
                const aAmtOk = a.bestAmtDiff <= Math.max(toleranceEgp, 5) ? 0 : 1;
                const bAmtOk = b.bestAmtDiff <= Math.max(toleranceEgp, 5) ? 0 : 1;
                if (aAmtOk !== bAmtOk) return aAmtOk - bAmtOk;
                if (a.daysDiff !== b.daysDiff) return a.daysDiff - b.daysDiff;
                return a.bestAmtDiff - b.bestAmtDiff;
              });

            const best = scored[0];
            if (best && best.bestAmtDiff <= Math.max(toleranceEgp, 5) && best.daysDiff <= 21) {
              matchedOrder = best.c;
              matchedBy = 'phone_amount';
            } else if (best && best.daysDiff <= 10 && !matchedOrderIdsInSheets.has(best.c.id)) {
              // High-confidence suggestion for phone + close date (±10 days)
              suggestedOrderMatch = {
                orderId: best.c.id,
                orderNumber: best.c.orderNumber || best.c.id,
                customerName: best.c.customerName || '',
                phone: best.c.customerPhone || '',
                date: String(best.c.date || best.c.createdAt || '').slice(0, 10),
                expectedGrossCod: best.exp?.expectedGrossCod || 0,
                reason: `تطابق الهاتف + تاريخ قريب (${best.daysDiff} يوم)`,
                confidence: best.bestAmtDiff <= 50 ? 'high' : 'medium'
              };
            }
          }
        }

        // Level 3C Suggestion: Exact COD Amount + Name overlap + Date ±7d (when phone missing or different)
        if (!matchedOrder && !suggestedOrderMatch && totalCustomerCollected > 0 && customerName && rowRefDateMs !== null) {
          const normRowName = customerName.toLowerCase().replace(/[^\u0600-\u06FFa-z0-9\s]/g, '').trim();
          const rowTokens = normRowName.split(/\s+/).filter(t => t.length >= 2);
          if (rowTokens.length > 0) {
            let bestCand: { order: Order; exp: OrderCodExpectation; daysDiff: number } | null = null;
            for (const o of orders) {
              if (matchedOrderIdsInSheets.has(o.id)) continue;
              const exp = expectationsByOrderId.get(o.id);
              if (!exp || Math.abs(exp.expectedGrossCod - totalCustomerCollected) > Math.max(toleranceEgp, 2)) {
                continue;
              }
              const oMs = parseOrderDateMs(o.date || o.createdAt);
              if (oMs === null) continue;
              const daysDiff = Math.abs(Math.round((rowRefDateMs - oMs) / 86400000));
              if (daysDiff > 10) continue;
              const oName = String(o.customerName || '').toLowerCase();
              const overlap = rowTokens.filter(t => oName.includes(t)).length;
              if (overlap >= 1 && (!bestCand || daysDiff < bestCand.daysDiff)) {
                bestCand = { order: o, exp, daysDiff };
              }
            }
            if (bestCand) {
              suggestedOrderMatch = {
                orderId: bestCand.order.id,
                orderNumber: bestCand.order.orderNumber || bestCand.order.id,
                customerName: bestCand.order.customerName || '',
                phone: bestCand.order.customerPhone || '',
                date: String(bestCand.order.date || bestCand.order.createdAt || '').slice(0, 10),
                expectedGrossCod: bestCand.exp.expectedGrossCod,
                reason: `تطابق اسم العميل + مبلغ الـ COD + تاريخ قريب (${bestCand.daysDiff} يوم)`,
                confidence: 'medium'
              };
            }
          }
        }

        expectation = matchedOrder ? expectationsByOrderId.get(matchedOrder.id) || null : null;
      }

      const whTypeMeta =
        (trackingKey ? crossSheetWarehouseMap.get(trackingKey) : undefined) ||
        (businessRefKey ? crossSheetWarehouseMap.get(businessRefKey) : undefined);
      const ccMetaForRow = trackingKey ? cashCyclesByKey.get(trackingKey) : undefined;
      const resolvedOldType =
        rawRowOldType || opRowMeta?.oldType || ccMetaForRow?.oldType || whTypeMeta?.oldType || '';
      const baseResolvedRowType = resolveEffectiveShipmentType(
        rawRowType || sheetType,
        resolvedOldType,
        opRowMeta?.sheetType,
        opRowMeta?.oldType,
        matchedOrder,
        ccMetaForRow?.orderType || whTypeMeta?.sheetType || whTypeMeta?.oldType
      );
      const isPickAndChooseByFeeOnReturn =
        isReturnedOrUncollectedStatus(sheetStatus || opRowMeta?.deliveryState) &&
        isGenericOrRtoShipmentType(baseResolvedRowType) &&
        isBostaPickAndChooseReturnFeeFingerprint(
          sheetFeesAmount,
          shippingFees || ccMetaForRow?.shippingFees || 0
        );
      const resolvedRowType = isPickAndChooseByFeeOnReturn
        ? 'PICK_AND_CHOOSE'
        : baseResolvedRowType;
      const isRowPickAndChoose =
        isPickAndChooseByFeeOnReturn ||
        isPickAndChooseShipmentType(
          resolvedRowType,
          rawRowType,
          resolvedOldType,
          opRowMeta?.sheetType,
          opRowMeta?.oldType,
          ccMetaForRow?.orderType,
          ccMetaForRow?.oldType,
          matchedOrder?.shipmentType,
          matchedOrder?.bostaDeliveryType,
          whTypeMeta?.sheetType,
          whTypeMeta?.oldType,
          rowNotes
        );
      if (isRowPickAndChoose && opRowMeta && !isPickAndChooseShipmentType(opRowMeta.sheetType, opRowMeta.oldType)) {
        opRowMeta.sheetType = 'PICK_AND_CHOOSE';
        if (!opRowMeta.oldType) opRowMeta.oldType = 'PICK_AND_CHOOSE';
      }
      const isRowExchangeShipment =
        isRowPickAndChoose ||
        isExchangeShipmentType(
          resolvedRowType,
          rawRowType,
          resolvedOldType,
          opRowMeta?.sheetType,
          opRowMeta?.oldType,
          ccMetaForRow?.orderType,
          ccMetaForRow?.oldType,
          matchedOrder?.shipmentType,
          matchedOrder?.orderType,
          matchedOrder?.bostaDeliveryType,
          whTypeMeta?.sheetType,
          whTypeMeta?.oldType
        ) ||
        isExchangedStatusText(sheetStatus) ||
        isExchangedStatusText(opRowMeta?.deliveryState);
      const hasCrpNoteSignal =
        totalCustomerCollected === 0 &&
        /استرجاع[\s_-]*من[\s_-]*العميل|سحب[\s_-]*من[\s_-]*العميل|سحب[\s_-]*للصيانة|سحب[\s_-]*صيانة|منتج[\s_-]*صيانة|customer[\s_-]*return[\s_-]*pickup|\bcrp\b/i.test(
          `${rowNotes} ${packageDescription}`
        );
      const isRowCustomerReturnPickup =
        !isRowExchangeShipment &&
        (isCustomerReturnPickupShipmentType(
          resolvedRowType,
          rawRowType,
          resolvedOldType,
          opRowMeta?.sheetType,
          opRowMeta?.oldType,
          matchedOrder?.shipmentType,
          matchedOrder?.orderType,
          matchedOrder?.bostaDeliveryType,
          whTypeMeta?.sheetType,
          whTypeMeta?.oldType
        ) ||
          hasCrpNoteSignal);

      // Resolve Points / Credits usage and whether remaining fee difference was deducted from collected COD
      const pointsCreditsUsed =
        explicitSheetPointsCredits > 0
          ? explicitSheetPointsCredits
          : expectation && expectation.prepaidShippingPointsUsed > 0
          ? expectation.prepaidShippingPointsUsed
          : 0;
      const netCandidateWithPointsOffset =
        Math.round(
          (totalCustomerCollected -
            sheetFeesAmount +
            flexShipAmount +
            nonPointsDiscounts +
            pointsCreditsUsed) *
            100
        ) / 100;
      const netCandidateWithoutPointsOffset =
        Math.round(
          (totalCustomerCollected - sheetFeesAmount + flexShipAmount + nonPointsDiscounts) * 100
        ) / 100;
      const pointsOffsetAppliesToSheetFees =
        pointsCreditsUsed > 0 &&
        (rawRowPointsCredits > 0 ||
          Math.abs(sheetNetPayout - netCandidateWithPointsOffset) <=
            Math.abs(sheetNetPayout - netCandidateWithoutPointsOffset));
      const effectivePointsOffsetInMath = pointsOffsetAppliesToSheetFees ? pointsCreditsUsed : 0;
      const discountsAndCredits =
        Math.round((nonPointsDiscounts + effectivePointsOffsetInMath) * 100) / 100;

      let codFeeDifferenceDeducted = 0;
      let pointsUsageMode: SheetAuditRow['pointsUsageMode'];
      if (pointsCreditsUsed > 0) {
        if (totalCustomerCollected > 0) {
          codFeeDifferenceDeducted = Math.max(
            0,
            Math.round((totalCustomerCollected + flexShipAmount - sheetNetPayout) * 100) / 100
          );
        } else {
          codFeeDifferenceDeducted = Math.max(
            0,
            Math.round((sheetFeesAmount - effectivePointsOffsetInMath - nonPointsDiscounts) * 100) /
              100
          );
        }
        pointsUsageMode =
          codFeeDifferenceDeducted > 0.5 ? 'partial_points_cod_diff' : 'full_points';
      }

      const primaryKey = trackingKey || businessRefKey || phoneRaw;
      const dedupeKey = trackingKey || businessRefKey || (matchedOrder ? matchedOrder.id : primaryKey);
      const isDuplicateInUpload = Boolean(dedupeKey && seenKeysInAudit.has(dedupeKey));
      if (dedupeKey) seenKeysInAudit.add(dedupeKey);
      if (matchedOrder) matchedOrderIdsInSheets.add(matchedOrder.id);

      // Determine Bosta / Carrier Cash-out Status Signals
      const returnedOrFailed = isReturnedOrUncollectedStatus(sheetStatus);
      const deliveredInSheet = isExplicitDeliveredStatus(sheetStatus) || Boolean(sheetDeliveredAt && !returnedOrFailed && !isSheetInTransitStatus(sheetStatus));
      const inTransitInSheet = isSheetInTransitStatus(sheetStatus) && !deliveredInSheet && !returnedOrFailed;

      // Update Transactions cashout linkage counters (only once per unique shipment row)
      if (sheetCashoutId && !isDuplicateInUpload) {
        const tx = cashoutMap.get(sheetCashoutId);
        if (tx) {
          tx.linkedOrderCount += 1;
          if (returnedOrFailed || (isRowCustomerReturnPickup && totalCustomerCollected === 0)) {
            tx.linkedReturnedCount += 1;
          } else {
            tx.linkedDeliveredCount += 1;
          }
          const rowEffectiveFees =
            sheetFeesAmount > 0
              ? sheetFeesAmount
              : Math.max(0, Math.round((totalCustomerCollected - sheetNetPayout) * 100) / 100);
          tx.linkedGrossTotal = Math.round((tx.linkedGrossTotal + totalCustomerCollected) * 100) / 100;
          tx.linkedNetTotal = Math.round((tx.linkedNetTotal + sheetNetPayout) * 100) / 100;
          tx.linkedFeesTotal =
            Math.round((tx.linkedFeesTotal + rowEffectiveFees) * 100) / 100;
        }
      }

      const hasCashCyclesSchema = Boolean(sheetPaymentStatus) || file.role === 'cash_cycles';
      const notPaidFlag = isExplicitNotPaid(sheetPaymentStatus);
      const missingCashoutId = !sheetCashoutId;
      const paidProofFlag = isExplicitPaid(sheetPaymentStatus) || Boolean(sheetCashoutId);

      let category: SheetRowCategory = 'not_found';
      let netVariance = 0;
      let grossVariance = 0;
      let feesVariance = 0;
      let moneyStatusLabel = 'غير محدد';
      let reasonSummary = '';

      let warehouseReturnStatus: WarehouseReturnStatus | undefined;
      let warehouseReturnNote: string | undefined;

      if (isDuplicateInUpload || expectation?.isAlreadySettled) {
        category = 'duplicate';
        moneyStatusLabel = isSupersededPass ? 'نسخة أقدم مستبدلة' : 'مكرر / محصّل مسبقاً';
        reasonSummary = isSupersededPass
          ? 'نسخة أقدم لنفس البوليصة — تم اعتماد الحالة/التحصيل الأحدث تلقائياً في الدفعة'
          : isDuplicateInUpload
          ? 'تم تكرار هذه البوليصة أكثر من مرة في الشيتات المرفوعة (تم اعتماد النسخة الأحدث تلقائياً)'
          : `تم تحصيل هذا الأوردر مسبقاً${
              expectation?.settledBatchNumber ? ` (دفعة ${expectation.settledBatchNumber})` : ' بالنظام'
            }`;
      } else if (isRowCustomerReturnPickup && totalCustomerCollected === 0 && !inTransitInSheet) {
        category = 'not_collected_customer';
        const sheetLow = sheetStatus.toLowerCase();
        const isDeletedState =
          sheetLow.includes('deleted') || sheetLow.includes('canceled') || sheetLow.includes('cancelled');
        const opDeliveryStr = opRowMeta?.deliveryState || sheetStatus;
        const opDeliveryLow = opDeliveryStr.toLowerCase();
        const isCrpDeliveredBackToMerchant =
          deliveredInSheet ||
          opDeliveryLow.includes('delivered') ||
          opDeliveryLow.includes('returned to origin') ||
          opDeliveryLow.includes('returned to business') ||
          returnAttemptsCount > 0 ||
          Boolean(opRowMeta?.deliveredAt || sheetDeliveredAt);
        const isStillAtBostaHubOrTransit =
          !isCrpDeliveredBackToMerchant &&
          (opDeliveryLow.includes('received at warehouse') ||
            opDeliveryLow.includes('returning') ||
            opDeliveryLow.includes('exception') ||
            opDeliveryLow.includes('hold') ||
            opDeliveryLow.includes('terminat'));

        if (isDeletedState && !opRowMeta?.pickedUpDate) {
          warehouseReturnStatus = 'canceled_before_pickup';
          warehouseReturnNote = 'بوليصة استرجاع من العميل (CRP) ملغاة قبل سحب المنتج من العميل';
        } else if (isCrpDeliveredBackToMerchant) {
          const retDateDisplay = opRowMeta?.deliveredAt || sheetDeliveredAt || sheetDate;
          warehouseReturnStatus = 'returned_to_merchant_confirmed';
          warehouseReturnNote = `استرجاع من عند العميل (CRP / صيانة) — تم سحب المنتج من العميل وتسليمه لمخزنك بتأكيد بوسطة (${retDateDisplay || opDeliveryStr || 'Delivered'})${currentHub ? ` — عبر ${currentHub}` : ''}`;
        } else if (isStillAtBostaHubOrTransit) {
          warehouseReturnStatus = 'still_at_bosta_hub';
          warehouseReturnNote = `شحنة استرجاع من العميل (CRP) حالياً في (${opDeliveryStr}) بفرع ${currentHub || 'بوسطة'} ولم تُسلّم لمخزنك بعد`;
        } else {
          warehouseReturnStatus = 'no_return_proof';
          warehouseReturnNote = `بوليصة استرجاع من العميل (CRP) بحالة (${opDeliveryStr}) — راجع استلام المنتج بالمخزن`;
        }

        const crpPointsNote =
          pointsCreditsUsed > 0
            ? codFeeDifferenceDeducted > 0
              ? ` (خُصم ${pointsCreditsUsed.toLocaleString()} ج.م من النقاط و${codFeeDifferenceDeducted.toLocaleString()} ج.م فرق مصاريف)`
              : ` (خُصم الشحن ${pointsCreditsUsed.toLocaleString()} ج.م من النقاط)`
            : '';
        moneyStatusLabel = isDeletedState
          ? 'استرجاع ملغي (CRP)'
          : pointsCreditsUsed > 0 && sheetNetPayout === 0
          ? `استرجاع من العميل — خُصم من النقاط (${pointsCreditsUsed.toLocaleString()} ج.م)`
          : file.role === 'cash_cycles' && sheetNetPayout < 0
          ? `استرجاع من العميل — شحن ${Math.abs(sheetNetPayout).toLocaleString()} ج.م`
          : 'استرجاع من العميل (CRP / صيانة)';
        reasonSummary = isDeletedState
          ? 'بوليصة استرجاع من العميل ملغاة (Deleted) — لا تأثير مالي'
          : `شحنة استرجاع من عند العميل (CRP / سحب صيانة)${
              sheetCashoutId ? ` — دفعة (${sheetCashoutId})` : ''
            }${
              sheetFeesAmount > 0
                ? ` — رسوم شحن الاسترجاع ${sheetFeesAmount.toLocaleString()} ج.م`
                : ' — سحب منتج من العميل بدون تحصيل COD'
            }${crpPointsNote}`;
      } else if (returnedOrFailed) {
        category = 'not_collected_customer';
        const sheetLow = sheetStatus.toLowerCase();
        const isDeletedState =
          sheetLow.includes('deleted') || sheetLow.includes('canceled') || sheetLow.includes('cancelled');
        const opDeliveryStr = opRowMeta?.deliveryState || sheetStatus;
        const opDeliveryLow = opDeliveryStr.toLowerCase();
        const isReturnedToOriginConfirmed =
          (opDeliveryLow.includes('returned to origin') || opDeliveryLow.includes('returned to business')) &&
          (returnAttemptsCount > 0 || Boolean(opRowMeta?.deliveredAt));
        const isStillAtBostaHubOrTransit =
          opDeliveryLow.includes('received at warehouse') ||
          opDeliveryLow.includes('returning') ||
          opDeliveryLow.includes('exception') ||
          opDeliveryLow.includes('hold') ||
          opDeliveryLow.includes('terminat');

        if (isDeletedState && !opRowMeta?.pickedUpDate) {
          warehouseReturnStatus = 'canceled_before_pickup';
          warehouseReturnNote = 'بوليصة ملغاة/محذوفة قبل استلام المندوب — المنتج لم يخرج من مخزنك';
        } else if (isReturnedToOriginConfirmed) {
          const retDateDisplay = opRowMeta?.deliveredAt || sheetDeliveredAt || sheetDate;
          if (
            matchWithStoreOrders &&
            matchedOrder &&
            matchedOrder.stockDeducted === true &&
            !isOrderCancelledOrReturned(matchedOrder)
          ) {
            warehouseReturnStatus = 'returned_stock_not_restored';
            warehouseReturnNote = `بوسطة أكدت عودة الطرد للراسل (${retDateDisplay || 'Returned to origin'} · محاولة إرجاع ${Math.max(1, returnAttemptsCount)}) لكن الأوردر #${matchedOrder.orderNumber} مازال مخصوماً من المخزون بالنظام (${matchedOrder.status})!`;
          } else {
            warehouseReturnStatus = 'returned_to_merchant_confirmed';
            warehouseReturnNote = `رجع لمخزنك بتأكيد بوسطة (${retDateDisplay ? `تسليم للراسل ${retDateDisplay}` : 'Returned to origin'}${returnAttemptsCount > 0 ? ` · ${returnAttemptsCount} محاولة إرجاع` : ''})${currentHub ? ` — عبر ${currentHub}` : ''}`;
          }
        } else if (opRowMeta && isStillAtBostaHubOrTransit) {
          warehouseReturnStatus = 'still_at_bosta_hub';
          warehouseReturnNote = `لم يرجع لمخزنك بعد: حالة الشحنة ببوسطة (${opDeliveryStr}) في ${currentHub || 'فرع بوسطة'} بعدد محاولات إرجاع (${returnAttemptsCount})`;
        } else {
          warehouseReturnStatus = 'no_return_proof';
          warehouseReturnNote =
            bostaOrderFiles.length === 0
              ? 'مسجل مرتجع في Cash Cycles فقط — ارفع شيت Deliveries_Export للتأكد من Return Attempts Count ووصوله لمخزنك'
              : `مسجل (${opDeliveryStr}) بدون إثبات تسليم للراسل (Return Attempts = ${returnAttemptsCount}) — راجع جرد مخزنك الفعلي`;
        }

        const returnPointsNote =
          pointsCreditsUsed > 0
            ? codFeeDifferenceDeducted > 0
              ? ` (خُصم ${pointsCreditsUsed.toLocaleString()} ج.م من النقاط وفرق المصاريف ${codFeeDifferenceDeducted.toLocaleString()} ج.م من الرصيد)`
              : ` (خُصمت مصاريف الشحن ${pointsCreditsUsed.toLocaleString()} ج.م بالكامل من النقاط)`
            : '';
        const isZeroFwdAttemptReturn =
          opRowMeta?.forwardAttemptsCount === 0 &&
          (opRowMeta.returnAttemptsCount > 0 || opRowMeta.totalAttemptsCount >= 1);
        const rawOrOrderExc = exceptionReason || matchedOrder?.bostaReason || '';
        const translatedRowExc = rawOrOrderExc
          ? translateBostaExceptionReason(rawOrOrderExc) || rawOrOrderExc
          : isZeroFwdAttemptReturn
          ? 'خارج نطاق التغطية (0 محاولة تسليم للعميل)'
          : '';
        if (!opRowMeta?.exceptionReason && translatedRowExc && opRowMeta) {
          opRowMeta.exceptionReason = rawOrOrderExc || translatedRowExc;
        }
        const rowTypeLabelPrefix = isRowPickAndChoose
          ? 'مرتجع توصيل جزئي (PICK_AND_CHOOSE)'
          : isRowExchangeShipment
          ? 'مرتجع استبدال (EXCHANGE)'
          : 'مرتجع';
        moneyStatusLabel = isDeletedState
          ? 'بوليصة ملغاة / محذوفة'
          : pointsCreditsUsed > 0 && sheetNetPayout === 0
          ? `${rowTypeLabelPrefix} — خُصم من النقاط (${pointsCreditsUsed.toLocaleString()} ج.م)`
          : file.role === 'cash_cycles' && sheetNetPayout < 0
          ? `${rowTypeLabelPrefix} — خُصم ${Math.abs(sheetNetPayout).toLocaleString()} ج.م`
          : 'لم يتم التحصيل من العميل';
        reasonSummary = isDeletedState
          ? 'بوليصة محذوفة (Deleted) — لا تأثير مالي'
          : file.role === 'cash_cycles'
          ? `${rowTypeLabelPrefix} (Cash-out: ${sheetCashoutId || '-'})${
              translatedRowExc ? ` · ${translatedRowExc}` : ''
            }${isZeroFwdAttemptReturn ? ' · 0 محاولة تسليم' : ''} — خصم شحن ${sheetFeesAmount.toLocaleString()} ج.م${returnPointsNote}${
              flexShipAmount > 0 ? ` (منه Flex Ship ${flexShipAmount.toLocaleString()} ج.م)` : ''
            }`
          : `${rowTypeLabelPrefix} بحالة (${sheetStatus})${
              translatedRowExc ? ` — ${translatedRowExc}` : ' — لم يُحصّل لها كاش'
            }${isZeroFwdAttemptReturn ? ' (0 محاولة تسليم)' : ''}${returnPointsNote}`;
      } else if (inTransitInSheet && file.role === 'bosta_orders') {
        category = 'in_transit_sheet';
        const isAtBostaHubWarehouse = sheetStatus.toLowerCase().includes('received at warehouse');
        const isRtoSittingAtHub = isAtBostaHubWarehouse && (resolvedRowType.toLowerCase() === 'rto' || (opRowMeta?.exceptionReason || '').toLowerCase().includes('cancel'));
        if (isRtoSittingAtHub) {
          warehouseReturnStatus = 'still_at_bosta_hub';
          warehouseReturnNote = `عبارة Received at warehouse تعني مخزن بوسطة (${currentHub || 'Hub'}) — مرتجع لم يرجع لمخزنك بعد!`;
          moneyStatusLabel = `بمخزن بوسطة (${currentHub || 'RTO'})`;
          reasonSummary = `مرتجع (RTO) وصل مخزن/فرع بوسطة (${currentHub || 'بوسطة'}) ولم يرجع لمخزنك بعد${exceptionReason ? ` — ${exceptionReason}` : ''}`;
        } else if (isRowCustomerReturnPickup) {
          moneyStatusLabel = `قيد سحب استرجاع من العميل (${sheetStatus})`;
          reasonSummary = `شحنة استرجاع من العميل (CRP / صيانة) جاري سحبها أو نقلها ببوسطة (${sheetStatus}${currentHub ? ` — ${currentHub}` : ''})`;
        } else {
          moneyStatusLabel = `قيد التشغيل (${sheetStatus})`;
          reasonSummary = `الشحنة حالياً في بوسطة (${sheetStatus}${currentHub ? ` — ${currentHub}` : ''}) ولم تُسلّم بعد`;
        }
      } else if (
        // Case A: Warehouse sheet row missing from uploaded Bosta Orders & Cash Cycles (in OFF mode)
        !matchWithStoreOrders &&
        file.role === 'warehouse_orders'
      ) {
        category = 'collected_untransferred';
        moneyStatusLabel = 'مفقود من شيتات بوسطة';
        reasonSummary = 'الأوردر موجود بشيت المستودع المرفوع ولم يظهر في شيت أوردرات بوسطة أو Cash Cycles';
      } else if (
        // Case B: Bosta Orders row is DELIVERED with COD or Online Payment > 0, and has no Cash-out ID / Cash Cycles entry
        file.role === 'bosta_orders' &&
        deliveredInSheet &&
        totalCustomerCollected > 0 &&
        !sheetCashoutId
      ) {
        category = 'collected_untransferred';
        moneyStatusLabel =
          cashCycleFiles.length > 0
            ? isCarrierOnlinePayment
              ? 'مسلّم (دفع أونلاين) ولم يدخل Cash Cycles'
              : 'تم التسليم ولم يدخل Cash Cycles'
            : isCarrierOnlinePayment
            ? 'دفع أونلاين لشركة الشحن — لم يثبت تحويله'
            : 'متحصل من العميل — لم يثبت تحويله';
        reasonSummary =
          cashCycleFiles.length > 0
            ? `أوردر مسلّم ببوسطة (${
                isCarrierOnlinePayment
                  ? `العميل دفع لشركة الشحن أونلاين ${totalCustomerCollected.toLocaleString()} ج.م`
                  : 'COD > 0'
              }) ولم يظهر في شيت Cash Cycles المرفوع`
            : `أوردر مسلّم بشيت بوسطة وحُصّل المبلغ من العميل (${
                isCarrierOnlinePayment ? 'دفع أونلاين لشركة الشحن' : 'كاش COD'
              })، لكن لا يوجد إثبات تحويل أو Cash-out ID`;
      } else if (
        // Case C: Cash Cycles row where Delivered & COD/Online > 0, but Payment Status = Not Paid & no Cash-out ID!
        hasCashCyclesSchema &&
        (deliveredInSheet || totalCustomerCollected > 0) &&
        (notPaidFlag || missingCashoutId) &&
        !paidProofFlag
      ) {
        category = 'collected_untransferred';
        const colTypeAr = isCarrierOnlinePayment ? 'أونلاين من العميل' : 'من العميل';
        moneyStatusLabel = hasGeneralTransactionsCashout
          ? 'محتجز / يوجد تحويل عام غير مربوط'
          : isCarrierOnlinePayment
          ? 'محصل أونلاين بشركة الشحن — لم يُحوّل'
          : 'متحصل وموجود بدورة الحساب — لم يُحوّل';
        reasonSummary = hasGeneralTransactionsCashout
          ? `بوسطة حصلت ${totalCustomerCollected.toLocaleString()} ج.م ${colTypeAr} (Payment Status: ${sheetPaymentStatus || 'Not Paid'}, Cash-out ID: N/A) — يوجد تحويل إجمالي في Transactions لكن هذا الأوردر غير مربوط به`
          : `بوسطة حصلت ${totalCustomerCollected.toLocaleString()} ج.م ${colTypeAr}، لكن الحالة (${sheetPaymentStatus || 'Not Paid'}) ولا يوجد رقم تحويل Cash-out ID`;
      } else if (matchWithStoreOrders && !matchedOrder) {
        category = 'not_found';
        moneyStatusLabel = 'غير مسجل بالطلبات';
        reasonSummary = 'رقم البوليصة / المرجع غير مطابق لأي أوردر مسجل بقسم الطلبات في المتجر';
      } else if (!matchWithStoreOrders && warehouseFiles.length > 0 && !crossSheetWarehouseMap.has(trackingKey) && !crossSheetWarehouseMap.has(businessRefKey)) {
        category = 'not_found';
        moneyStatusLabel = 'غير موجود بشيت المستودع';
        reasonSummary = 'الشحنة موجودة بشيت بوسطة ولكنها غير مسجلة بشيت أوردرات المستودع المرفوع';
      } else {
        // Financial Comparison (against Store Order if ON, or against Sheet internal/Warehouse math if OFF)
        const onlineNoteSuffix =
          isCarrierOnlinePayment && onlinePaymentAmount > 0
            ? ` · العميل دفع لشركة الشحن أونلاين (${onlinePaymentAmount.toLocaleString()} ج.م)`
            : '';
        const pointsExplainSuffix =
          pointsCreditsUsed > 0
            ? pointsUsageMode === 'partial_points_cod_diff'
              ? ` · شركة الشحن خصمت ${pointsCreditsUsed.toLocaleString()} ج.م من النقاط وفرق المصاريف (${codFeeDifferenceDeducted.toLocaleString()} ج.م) خُصم من المبلغ المحصل`
              : ` · شركة الشحن خصمت مصاريف الشحنة (${pointsCreditsUsed.toLocaleString()} ج.م) من رصيد النقاط`
            : '';

        if (matchWithStoreOrders && expectation) {
          // If the store order was marked prepaid/online so expectedGrossCod became 0, but the customer actually paid the CARRIER online (onlinePaymentAmount > 0), use the order's actual total value for carrier comparison
          const rawOrderTotalValue =
            expectation.expectedGrossCod > 0
              ? expectation.expectedGrossCod
              : isCarrierOnlinePayment && totalCustomerCollected > 0
              ? Math.round(
                  (Number(matchedOrder?.totalAmountOverride ?? matchedOrder?.totalPrice) ||
                    totalCustomerCollected) *
                    100
                ) / 100
              : 0;
          const baseExpectedFees =
            expectation.expectedCarrierFees > 0
              ? expectation.expectedCarrierFees
              : isCarrierOnlinePayment && sheetFeesAmount > 0
              ? sheetFeesAmount
              : 0;

          // Account for carrier Points/Credits deduction (full points 6872300143 or partial points + COD fee difference 4477489825)
          const effectiveExpectedNetAfterPoints =
            pointsCreditsUsed > 0
              ? Math.max(
                  0,
                  Math.round(
                    (rawOrderTotalValue -
                      (pointsUsageMode === 'partial_points_cod_diff' &&
                      Math.abs(
                        sheetNetPayout -
                          (totalCustomerCollected - codFeeDifferenceDeducted)
                      ) <= toleranceEgp
                        ? codFeeDifferenceDeducted
                        : Math.max(0, baseExpectedFees - pointsCreditsUsed - nonPointsDiscounts)) +
                      flexShipAmount) *
                      100
                  ) / 100
                )
              : Math.max(0, Math.round((rawOrderTotalValue - baseExpectedFees) * 100) / 100);

          const targetExpected =
            mapping.amountMode === 'gross_only'
              ? rawOrderTotalValue
              : effectiveExpectedNetAfterPoints;
          const actualCompared =
            mapping.amountMode === 'gross_only' ? totalCustomerCollected : sheetNetPayout;

          netVariance = Math.round((actualCompared - targetExpected) * 100) / 100;
          grossVariance = Math.round((totalCustomerCollected - rawOrderTotalValue) * 100) / 100;
          feesVariance = Math.round((sheetFeesAmount - baseExpectedFees) * 100) / 100;

          if (Math.abs(netVariance) <= toleranceEgp) {
            category = 'matched_ready';
            moneyStatusLabel =
              pointsCreditsUsed > 0
                ? pointsUsageMode === 'partial_points_cod_diff'
                  ? `مطابق (نقاط + فرق من التحصيل${sheetCashoutId ? ` · ${sheetCashoutId}` : ''})`
                  : `مطابق (شحن مخصوم من النقاط${sheetCashoutId ? ` · ${sheetCashoutId}` : ''})`
                : isCarrierOnlinePayment && onlinePaymentAmount > 0
                ? `مطابق (دفع أونلاين للشحن${sheetCashoutId ? ` · ${sheetCashoutId}` : ''})`
                : sheetCashoutId
                ? `تم التحويل (${sheetCashoutId})`
                : 'مطابق وجاهز للاعتماد';
            const storePointsSuffix =
              expectation.prepaidShippingPointsUsed > 0 && pointsCreditsUsed === 0
                ? ` · شحن مسدد مقدماً (${expectation.prepaidShippingPointsUsed.toLocaleString()} ج.م) — صافي المحفظة المركزية ${expectation.expectedNetPayout.toLocaleString()} ج.م`
                : '';
            reasonSummary =
              matchedOrder && isOrderDeliveredStatus(matchedOrder)
                ? `مطابقة مالية تامة — جاهز للاعتماد كـ تم التحصيل${onlineNoteSuffix}${pointsExplainSuffix}${storePointsSuffix}`
                : `مطابق مالياً — سيتم ترقية حالته من (${matchedOrder?.status}) إلى (تم التحصيل)${onlineNoteSuffix}${pointsExplainSuffix}${storePointsSuffix}`;
          } else if (netVariance < -toleranceEgp) {
            category = 'short_paid';
            moneyStatusLabel = 'يوجد عجز في المبلغ';
            if (mapping.amountMode === 'gross_and_fees' && feesVariance > toleranceEgp) {
              const prepaidOverageDiff =
                expectation.prepaidShippingPointsUsed > 0
                  ? Math.max(0, Math.round((sheetFeesAmount - expectation.prepaidShippingPointsUsed) * 100) / 100)
                  : 0;
              reasonSummary =
                prepaidOverageDiff > toleranceEgp
                  ? `عجز ${Math.abs(netVariance).toLocaleString()} ج.م — شركة الشحن خصمت مصاريف إضافية (اختلاف وزن/حجم بمقدار ${prepaidOverageDiff.toLocaleString()} ج.م عن الشحن المقدم) وسيُخصم الفرق من التحصيل${onlineNoteSuffix}${pointsExplainSuffix}`
                  : `عجز ${Math.abs(netVariance).toLocaleString()} ج.م (شركة الشحن خصمت مصاريف إضافية بقيمة ${feesVariance.toLocaleString()} ج.م)${onlineNoteSuffix}${pointsExplainSuffix}`;
            } else {
              reasonSummary = `عجز في التحويل: ناقص ${Math.abs(netVariance).toLocaleString()} ج.م عن المستحق بالطلب${onlineNoteSuffix}${pointsExplainSuffix}`;
            }
          } else {
            category = 'over_paid';
            moneyStatusLabel = 'زيادة عن حساب الطلب';
            reasonSummary = `زيادة في المبلغ المحول قدرها +${netVariance.toLocaleString()} ج.م عن حساب المتجر${onlineNoteSuffix}${pointsExplainSuffix}`;
          }
        } else {
          // Cross-sheet ONLY mode (matchWithStoreOrders === false)
          const wh = crossSheetWarehouseMap.get(trackingKey) || crossSheetWarehouseMap.get(businessRefKey);
          const expectedGrossFromWh = wh ? wh.gross : totalCustomerCollected;
          const computedNet =
            Math.round(
              (totalCustomerCollected - sheetFeesAmount + flexShipAmount + discountsAndCredits) *
                100
            ) / 100;
          grossVariance = Math.round((totalCustomerCollected - expectedGrossFromWh) * 100) / 100;
          netVariance =
            wh && Math.abs(grossVariance) > toleranceEgp
              ? grossVariance
              : Math.round((sheetNetPayout - computedNet) * 100) / 100;

          if (Math.abs(netVariance) <= toleranceEgp) {
            category = 'matched_ready';
            moneyStatusLabel =
              pointsCreditsUsed > 0
                ? pointsUsageMode === 'partial_points_cod_diff'
                  ? `مطابق (نقاط + فرق من التحصيل${sheetCashoutId ? ` · ${sheetCashoutId}` : ''})`
                  : `مطابق (شحن مخصوم من النقاط${sheetCashoutId ? ` · ${sheetCashoutId}` : ''})`
                : isCarrierOnlinePayment && onlinePaymentAmount > 0
                ? `مطابق (دفع أونلاين للشحن${sheetCashoutId ? ` · ${sheetCashoutId}` : ''})`
                : sheetCashoutId
                ? `تم التحويل (${sheetCashoutId})`
                : 'مطابق بالشيتات';
            reasonSummary =
              pointsCreditsUsed > 0
                ? pointsUsageMode === 'partial_points_cod_diff'
                  ? `شركة الشحن خصمت ${pointsCreditsUsed.toLocaleString()} ج.م من النقاط وخصمت فرق المصاريف (${codFeeDifferenceDeducted.toLocaleString()} ج.م) من المبلغ المحصل — الصافي مطابق${onlineNoteSuffix}`
                  : `شركة الشحن خصمت مصاريف الشحنة (${pointsCreditsUsed.toLocaleString()} ج.م) من رصيد النقاط — الصافي مطابق${onlineNoteSuffix}`
                : isCarrierOnlinePayment && onlinePaymentAmount > 0
                ? `العميل دفع لشركة الشحن أونلاين (${onlinePaymentAmount.toLocaleString()} ج.م) وخصمت مصاريف الشحن (${sheetFeesAmount.toLocaleString()} ج.م) — الصافي مطابق`
                : wh
                ? 'مطابق بين شيت المستودع وشيت شركة الشحن'
                : 'حسابات الشيت (التحصيل − المصاريف = الصافي) متزنة ومطابقة';
          } else if (netVariance < -toleranceEgp) {
            category = 'short_paid';
            moneyStatusLabel = 'عجز بالشيتات';
            reasonSummary = wh
              ? `تحصيل الشيت أقل من قيمة شيت المستودع بـ ${Math.abs(netVariance).toLocaleString()} ج.م${onlineNoteSuffix}${pointsExplainSuffix}`
              : `صافي الشيت أقل من المعادلة الحسابية بـ ${Math.abs(netVariance).toLocaleString()} ج.م${onlineNoteSuffix}${pointsExplainSuffix}`;
          } else {
            category = 'over_paid';
            moneyStatusLabel = 'فرق زيادة بالشيتات';
            reasonSummary = `زيادة قدرها +${netVariance.toLocaleString()} ج.م${onlineNoteSuffix}${pointsExplainSuffix}`;
          }
        }
      }

      if (
        isRowExchangeShipment &&
        !warehouseReturnStatus &&
        isExchangedAndReturnedStatusText(opRowMeta?.deliveryState || sheetStatus)
      ) {
        const retDateDisplay = opRowMeta?.deliveredAt || sheetDeliveredAt || sheetDate;
        warehouseReturnStatus = 'returned_to_merchant_confirmed';
        warehouseReturnNote = `تم الاستبدال مع العميل واستلام الطرد القديم المرتجع لمخزنك بتأكيد بوسطة (${
          opRowMeta?.deliveryState || sheetStatus
        }${retDateDisplay ? ` · ${retDateDisplay}` : ''}${
          returnAttemptsCount > 0 ? ` · محاولات إرجاع: ${returnAttemptsCount}` : ''
        })${currentHub ? ` — عبر ${currentHub}` : ''} ✅`;
      }

      sheetRows.push({
        id: `${file.id}_${entry.sheetName}_${entry.rowIndex}`,
        fileName: file.fileName,
        fileRole: file.role,
        carrierName:
          file.carrierName ||
          (carrierPreset !== 'auto' ? CARRIER_PRESETS[carrierPreset].orderCarrierName : undefined) ||
          detectCarrierFromHeadersAndFilename(file.fileName, file.headers, carrierPreset).carrierName,
        sheetName: entry.sheetName,
        rowIndex: entry.rowIndex,
        trackingKey: trackingKey || businessRefKey || phoneRaw || `#${entry.rowIndex}`,
        businessRefKey: businessRefKey || undefined,
        phoneRaw,
        customerName: customerName || undefined,
        brandName: brandName || undefined,
        pickupCity: pickupCity || undefined,
        dropoffCity: dropoffCity || undefined,
        dropoffAddress: dropoffAddress || undefined,
        packageDescription: packageDescription || undefined,
        sheetType: resolvedRowType || undefined,
        oldType: resolvedOldType || undefined,
        isExchangeShipment: isRowExchangeShipment || undefined,
        isCustomerReturnPickup: isRowCustomerReturnPickup || undefined,
        onlinePaymentAmount: onlinePaymentAmount > 0 ? onlinePaymentAmount : undefined,
        depositAmount: depositAmount > 0 ? depositAmount : undefined,
        carrierPaymentMethod: carrierPaymentMethodRaw || undefined,
        isCarrierOnlinePayment: isCarrierOnlinePayment || undefined,
        pointsCreditsUsed: pointsCreditsUsed > 0 ? pointsCreditsUsed : undefined,
        codFeeDifferenceDeducted:
          pointsCreditsUsed > 0 ? codFeeDifferenceDeducted : undefined,
        pointsUsageMode,
        currentHub: currentHub || undefined,
        exceptionReason: exceptionReason || undefined,
        attemptsCount: attemptsCount > 0 ? attemptsCount : undefined,
        returnAttemptsCount: returnAttemptsCount > 0 ? returnAttemptsCount : 0,
        awbPrinted: awbPrinted || undefined,
        whatsappStatus: whatsappStatus || undefined,
        notes: rowNotes || undefined,
        expectedPickupDate: opRowMeta?.expectedPickupDate || undefined,
        expectedDeliveryDate: opRowMeta?.expectedDeliveryDate || undefined,
        scheduledAt: opRowMeta?.scheduledAt || undefined,
        onHoldTrials: opRowMeta && opRowMeta.onHoldTrials > 0 ? opRowMeta.onHoldTrials : undefined,
        deliveryDelayDays:
          opRowMeta?.expectedDeliveryDate &&
          opRowMeta?.deliveredAt &&
          /^\d{4}-\d{2}-\d{2}$/.test(opRowMeta.expectedDeliveryDate) &&
          /^\d{4}-\d{2}-\d{2}$/.test(opRowMeta.deliveredAt)
            ? Math.max(
                0,
                Math.floor(
                  (Date.parse(`${opRowMeta.deliveredAt}T00:00:00Z`) -
                    Date.parse(`${opRowMeta.expectedDeliveryDate}T00:00:00Z`)) /
                    86400000
                )
              )
            : undefined,
        warehouseReturnStatus,
        warehouseReturnNote,
        hasFlexShip: resolvedHasFlexShip,
        flexShipPaid: resolvedFlexShipPaid,
        flexShipValue: resolvedFlexShipValue > 0 ? resolvedFlexShipValue : undefined,
        sheetStatus,
        sheetPaymentStatus: sheetPaymentStatus || undefined,
        sheetCashoutId: sheetCashoutId || undefined,
        sheetDeliveredAt: sheetDeliveredAt || undefined,
        sheetPaidAt: sheetPaidAt || undefined,
        payoutLagDays,
        sheetDate: sheetDate || undefined,
        sheetGrossAmount: totalCustomerCollected > 0 ? totalCustomerCollected : sheetGrossAmount,
        sheetFeesAmount,
        sheetNetPayout,
        feeBreakdown:
          shippingFees > 0 ||
          vatFee > 0 ||
          openingPackageFees > 0 ||
          insuranceFees > 0 ||
          otherFees > 0 ||
          flexShipAmount > 0 ||
          flexShipFees > 0 ||
          pointsCreditsUsed > 0 ||
          onlinePaymentAmount > 0 ||
          depositAmount > 0
            ? {
                shippingFees,
                insuranceFees,
                vat: vatFee,
                openingPackageFees,
                otherFees,
                discountsAndCredits: Math.round(discountsAndCredits * 100) / 100,
                flexShipAmount,
                ...(flexShipFees > 0 ? { flexShipFees } : {}),
                ...(pointsCreditsUsed > 0 ? { pointsCreditsUsed } : {}),
                ...(onlinePaymentAmount > 0 ? { onlinePaymentAmount } : {}),
                ...(depositAmount > 0 ? { depositAmount } : {}),
                ...(onlinePaymentFees > 0 ? { onlinePaymentFees } : {})
              }
            : undefined,
        matchedOrder,
        matchedBy,
        suggestedOrderMatch,
        expectation,
        category,
        netVariance,
        grossVariance,
        feesVariance,
        moneyStatusLabel,
        reasonSummary,
        hasGeneralUnlinkedTransaction:
          category === 'collected_untransferred' && hasGeneralTransactionsCashout
      });
    });
  });

  // Attribute unlinked Transactions packing / pickup / compensation / balance adjustment rows
  // (where Bosta left Cashout ID blank or N/A) to the exact Cash Out that settled them
  if (orphanLedgerAdjustments.length > 0 && transactionsEntries.length > 0) {
    const chronoPositiveCashouts = [...transactionsEntries]
      .filter(tx => tx.cashoutAmount > 0 && tx.cashoutId !== '-')
      .sort((a, b) => {
        const da = a.date || '';
        const db = b.date || '';
        if (da !== db) return da.localeCompare(db);
        return b.rowIndex - a.rowIndex;
      });

    const dateDiffDays = (dFrom: string, dTo: string): number => {
      if (!dFrom || !dTo) return 9999;
      const t1 = Date.parse(dFrom);
      const t2 = Date.parse(dTo);
      if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 9999;
      return Math.round((t2 - t1) / 86400000);
    };

    const getCurGap = (tx: TransactionCashoutEntry): number =>
      Math.round(
        (tx.cashoutAmount - (tx.linkedNetTotal + tx.linkedAdjustmentsTotal - tx.transferFees)) *
          100
      ) / 100;

    const applyOrphanToCashout = (adj: OrphanTxAdjustment, tx: TransactionCashoutEntry) => {
      adj.assigned = true;
      if (adj.kind === 'packing') {
        tx.linkedPackingTotal = Math.round((tx.linkedPackingTotal + adj.amount) * 100) / 100;
      } else if (adj.kind === 'pickup') {
        tx.linkedPickupTotal = Math.round((tx.linkedPickupTotal + adj.amount) * 100) / 100;
      } else if (adj.kind === 'compensation') {
        tx.linkedCompensationsTotal =
          Math.round((tx.linkedCompensationsTotal + adj.amount) * 100) / 100;
      }
      tx.linkedAdjustmentsTotal =
        Math.round((tx.linkedAdjustmentsTotal + adj.amount) * 100) / 100;
      pushLinkedAdjustmentItem(tx, adj.kind, adj.ledgerRow);
      if (!adj.ledgerRow.cashoutId && tx.cashoutId && tx.cashoutId !== '-') {
        adj.ledgerRow.cashoutId = tx.cashoutId;
        if (!adj.ledgerRow.cashoutDate && tx.date) {
          adj.ledgerRow.cashoutDate = tx.date;
        }
      }
    };

    const tryMatchExactSubset = (
      candidates: OrphanTxAdjustment[],
      targetGap: number,
      tol = 1
    ): OrphanTxAdjustment[] | null => {
      if (candidates.length === 0) return null;
      // 1. All candidates sum to targetGap
      const fullSum =
        Math.round(candidates.reduce((s, a) => s + a.amount, 0) * 100) / 100;
      if (Math.abs(fullSum - targetGap) <= tol) return candidates;
      // 2. Single exact match
      const single = candidates.find(a => Math.abs(a.amount - targetGap) <= tol);
      if (single) return [single];
      // 3. Pair exact match
      const pool = candidates.slice(0, 24);
      for (let i = 0; i < pool.length; i++) {
        for (let j = i + 1; j < pool.length; j++) {
          const sum2 = Math.round((pool[i].amount + pool[j].amount) * 100) / 100;
          if (Math.abs(sum2 - targetGap) <= tol) return [pool[i], pool[j]];
        }
      }
      // 4. Triple exact match
      const smallPool = pool.slice(0, 16);
      for (let i = 0; i < smallPool.length; i++) {
        for (let j = i + 1; j < smallPool.length; j++) {
          for (let k = j + 1; k < smallPool.length; k++) {
            const sum3 =
              Math.round((smallPool[i].amount + smallPool[j].amount + smallPool[k].amount) * 100) /
              100;
            if (Math.abs(sum3 - targetGap) <= tol) {
              return [smallPool[i], smallPool[j], smallPool[k]];
            }
          }
        }
      }
      return null;
    };

    // Pass 1: Strict chronological window exact variance matching for linked cashouts
    chronoPositiveCashouts.forEach((tx, idx) => {
      if (tx.linkedOrderCount === 0 || !tx.date) return;
      const gap = getCurGap(tx);
      if (Math.abs(gap) <= 1) return;
      const prevDate = idx > 0 ? chronoPositiveCashouts[idx - 1].date : '';

      const strictWindow = orphanLedgerAdjustments.filter(a => {
        if (a.assigned || !a.dateStr) return false;
        if (prevDate) return a.dateStr > prevDate && a.dateStr <= tx.date;
        const diff = dateDiffDays(a.dateStr, tx.date);
        return diff >= 0 && diff <= 21;
      });
      let matched = tryMatchExactSubset(strictWindow, gap);

      if (!matched && prevDate) {
        const inclusiveWindow = orphanLedgerAdjustments.filter(
          a => !a.assigned && a.dateStr && a.dateStr >= prevDate && a.dateStr <= tx.date
        );
        matched = tryMatchExactSubset(inclusiveWindow, gap);
      }

      if (matched) {
        matched.forEach(a => applyOrphanToCashout(a, tx));
      }
    });

    // Pass 2: Wider date tolerance exact match (up to 14 days before, or +2 days posting lag)
    chronoPositiveCashouts.forEach(tx => {
      if (tx.linkedOrderCount === 0 || !tx.date) return;
      const gap = getCurGap(tx);
      if (Math.abs(gap) <= 1) return;
      const nearCandidates = orphanLedgerAdjustments
        .filter(a => {
          if (a.assigned || !a.dateStr) return false;
          const diff = dateDiffDays(a.dateStr, tx.date);
          return diff >= -2 && diff <= 14;
        })
        .sort((a, b) => Math.abs(dateDiffDays(a.dateStr, tx.date)) - Math.abs(dateDiffDays(b.dateStr, tx.date)));

      const matched = tryMatchExactSubset(nearCandidates, gap);
      if (matched) {
        matched.forEach(a => applyOrphanToCashout(a, tx));
      }
    });

    // Pass 3: Remaining strictly-in-window orphans — attach to unlinked cashouts OR reduce partial variance on linked cashouts
    chronoPositiveCashouts.forEach((tx, idx) => {
      if (!tx.date) return;
      const prevDate = idx > 0 ? chronoPositiveCashouts[idx - 1].date : '';
      const strictWindow = orphanLedgerAdjustments.filter(a => {
        if (a.assigned || !a.dateStr) return false;
        if (prevDate) return a.dateStr > prevDate && a.dateStr <= tx.date;
        const diff = dateDiffDays(a.dateStr, tx.date);
        return diff >= 0 && diff <= 14;
      });
      if (strictWindow.length === 0) return;

      if (tx.linkedOrderCount === 0) {
        strictWindow.forEach(a => applyOrphanToCashout(a, tx));
      } else {
        let gap = getCurGap(tx);
        if (Math.abs(gap) <= 1) return;
        strictWindow.forEach(a => {
          if (a.assigned) return;
          if (Math.abs(gap - a.amount) < Math.abs(gap) - 0.5) {
            applyOrphanToCashout(a, tx);
            gap = getCurGap(tx);
          }
        });
      }
    });
  }

  // Finalize Transactions summary
  let unlinkedCashoutTotal = 0;
  transactionsEntries.forEach(tx => {
    const netExpectedFromCyclesAndAdj =
      Math.round((tx.linkedNetTotal + tx.linkedAdjustmentsTotal - tx.transferFees) * 100) / 100;
    tx.bankVariance =
      tx.linkedOrderCount > 0
        ? Math.round((tx.cashoutAmount - netExpectedFromCyclesAndAdj) * 100) / 100
        : 0;
    if (tx.cashoutAmount > 0 && tx.cashoutId !== '-' && tx.linkedOrderCount === 0) {
      tx.isUnlinkedGeneralPayout = true;
      unlinkedCashoutTotal = Math.round((unlinkedCashoutTotal + tx.cashoutAmount) * 100) / 100;
    }
  });

  // Sort merged ledger rows chronologically newest-first so split category CSVs form one unified statement
  ledgerRows.sort((a, b) => {
    const da = a.date || '';
    const db = b.date || '';
    if (da !== db) return db.localeCompare(da);
    return a.rowIndex - b.rowIndex;
  });

  // Verify running-balance continuity across the merged Transactions ledger using before/after multiset conservation
  // (Supports both a single full statement with intra-day out-of-order rows AND multiple category-filtered Bosta CSVs merged together)
  const walletGaps: WalletBalanceGap[] = [];
  const withBalAll = ledgerRows.filter(r => r.balance !== null);
  const pickLatestDateRow = (rows: TransactionLedgerRow[]): TransactionLedgerRow | undefined => {
    if (rows.length === 0) return undefined;
    return [...rows].sort((a, b) => {
      const da = a.date || '';
      const db = b.date || '';
      if (da !== db) return db.localeCompare(da);
      return a.rowIndex - b.rowIndex;
    })[0];
  };

  const hasCollectionsInLedger = ledgerRows.some(r =>
    r.category.toLowerCase().includes('cash collection cycle')
  );
  const hasFeesOrCashoutsInLedger = ledgerRows.some(r => {
    const c = r.category.toLowerCase();
    return c.includes('bosta fees cycle') || c.includes('cash out');
  });
  const isCompleteLedgerMix = hasCollectionsInLedger && hasFeesOrCashoutsInLedger;

  let walletIntegrityStatus: TransactionsAuditSummary['walletIntegrityStatus'] = 'single_or_empty';

  if (withBalAll.length === 1) {
    currentWalletBalance = withBalAll[0].balance;
    walletIntegrityStatus = 'single_or_empty';
  } else if (withBalAll.length >= 2 && !isCompleteLedgerMix) {
    // User uploaded only a partial single-category export (e.g., Cash Out only or Compensation only)
    currentWalletBalance = pickLatestDateRow(withBalAll)?.balance ?? null;
    walletIntegrityStatus = 'partial_filtered';
  } else if (withBalAll.length >= 2 && isCompleteLedgerMix) {
    // Pool of "after-transaction balances" in piastres (1/100 EGP) across the unified ledger
    const afterPool = new Map<number, TransactionLedgerRow[]>();
    withBalAll.forEach(r => {
      const k = Math.round((r.balance as number) * 100);
      const list = afterPool.get(k) || [];
      list.push(r);
      afterPool.set(k, list);
    });

    const consumeAfter = (key: number): TransactionLedgerRow | null => {
      const list = afterPool.get(key);
      if (!list || list.length === 0) return null;
      const popped = list.pop() || null;
      if (list.length === 0) afterPool.delete(key);
      return popped;
    };

    const stillNeedBefore: TransactionLedgerRow[] = [];
    // Pass 1: exact cent match (0 tolerance) first so 0-amount or identical timestamps never steal fractional slots
    withBalAll.forEach(r => {
      const expectedBeforeCents = Math.round(((r.balance as number) - r.amount) * 100);
      if (!consumeAfter(expectedBeforeCents)) {
        stillNeedBefore.push(r);
      }
    });

    // Pass 2: allow <= 0.10 EGP cumulative floating-point rounding drift
    const unmatchedBefore: Array<{ row: TransactionLedgerRow; expectedBefore: number }> = [];
    stillNeedBefore.forEach(r => {
      const expectedBeforeCents = Math.round(((r.balance as number) - r.amount) * 100);
      let matched = false;
      for (let d = 1; d <= 10; d++) {
        if (consumeAfter(expectedBeforeCents + d) || consumeAfter(expectedBeforeCents - d)) {
          matched = true;
          break;
        }
      }
      if (!matched) {
        unmatchedBefore.push({
          row: r,
          expectedBefore: Math.round(expectedBeforeCents) / 100
        });
      }
    });

    const leftoverAfter: TransactionLedgerRow[] = [];
    afterPool.forEach(list => {
      list.forEach(r => leftoverAfter.push(r));
    });

    const sortedAfterDesc = [...leftoverAfter].sort((a, b) => {
      const da = a.date || '';
      const db = b.date || '';
      if (da !== db) return db.localeCompare(da);
      return a.rowIndex - b.rowIndex;
    });

    // The unconsumed closing row in the newest date slice is guaranteed to be the true final wallet balance
    currentWalletBalance =
      sortedAfterDesc[0]?.balance ?? pickLatestDateRow(withBalAll)?.balance ?? null;

    if (unmatchedBefore.length <= 1 && leftoverAfter.length <= 1) {
      walletIntegrityStatus = 'verified';
    } else {
      const sortedBeforeAsc = [...unmatchedBefore].sort((a, b) => {
        const da = a.row.date || '';
        const db = b.row.date || '';
        if (da !== db) return da.localeCompare(db);
        return b.row.rowIndex - a.row.rowIndex;
      });

      const brokenNewerList = sortedBeforeAsc.slice(1);
      const brokenOlderList = sortedAfterDesc.slice(1);

      const pairCount = Math.max(brokenNewerList.length, brokenOlderList.length);
      for (let i = 0; i < pairCount; i++) {
        const newerEntry = brokenNewerList[i];
        const olderRow = brokenOlderList[i] || brokenOlderList[brokenOlderList.length - 1];
        if (!newerEntry && !olderRow) continue;

        const newer = newerEntry ? newerEntry.row : withBalAll[0];
        const olderBalance = olderRow && olderRow.balance !== null ? olderRow.balance : 0;
        const expectedNewBal = Math.round((olderBalance + newer.amount) * 100) / 100;
        const actualNewBal = newer.balance as number;
        const gap =
          Math.round(
            (newerEntry ? newerEntry.expectedBefore - olderBalance : actualNewBal - expectedNewBal) *
              100
          ) / 100;

        if (Math.abs(gap) <= 0.5 && brokenNewerList.length === 0) continue;

        walletGaps.push({
          id: `wgap_${newer.fileName}_${newer.transactionId}_${olderRow?.transactionId || i}`,
          fileName: newer.fileName,
          newerTxId: newer.transactionId,
          olderTxId: olderRow?.transactionId || '-',
          newerDate: newer.date,
          olderDate: olderRow?.date || '',
          olderBalance,
          newerAmount: newer.amount,
          expectedNewBalance: expectedNewBal,
          actualNewBalance: actualNewBal,
          gapAmount: gap,
          reasonSummary: olderRow
            ? `فجوة أو تلاعب غير مفسر في تسلسل رصيد المحفظة بين (${olderRow.transactionId} رصيد ${olderBalance.toLocaleString()} ج.م) و(${newer.transactionId}): الرصيد المفترض قبل الحركة كان ${newerEntry?.expectedBefore.toLocaleString()} ج.م (فارق ${gap > 0 ? '+' : ''}${gap} ج.م)`
            : `فجوة أو تلاعب في رصيد الحركة ${newer.transactionId}: الرصيد السابق المفترض ${newerEntry?.expectedBefore.toLocaleString()} ج.م غير موجود بأي حركة سابقة`
        });
      }

      walletIntegrityStatus = walletGaps.length > 0 ? 'mismatch_found' : 'verified';
    }
  }

  const transactionsSummary: TransactionsAuditSummary = {
    hasTransactionsSheet: transactionFiles.length > 0,
    currentWalletBalance,
    totalCollectionCycles: Math.round(totalCollectionCycles * 100) / 100,
    totalBostaFeesCycles: Math.round(totalBostaFeesCycles * 100) / 100,
    netCycleBalance: Math.round((totalCollectionCycles - totalBostaFeesCycles) * 100) / 100,
    totalCashouts: Math.round(totalCashouts * 100) / 100,
    totalTransferFees: Math.round(totalTransferFees * 100) / 100,
    totalCompensations: Math.round(totalCompensations * 100) / 100,
    packingMaterialNet: Math.round(packingMaterialNet * 100) / 100,
    pickupFeesTotal: Math.round(pickupFeesTotal * 100) / 100,
    adjustmentsTotal: Math.round(adjustmentsTotal * 100) / 100,
    unlinkedCashoutTotal,
    walletIntegrityStatus,
    walletGaps,
    walletCompensations: [],
    undocumentedWalletCompCount: 0,
    undocumentedWalletCompAmount: 0,
    entries: transactionsEntries,
    ledgerRows
  };

  // Reverse Hunter on Live Store Orders (only active when matchWithStoreOrders === true)
  const uncollectedDelivered: MissingOrderAlert[] = [];
  const inTransitOverdue: MissingOrderAlert[] = [];
  let healthyInTransitCount = 0;
  let alreadySettledCount = 0;

  if (matchWithStoreOrders) {
    orders.forEach(order => {
      if (carrierFilter !== 'all' && (order.shippingCompany || 'غير محدد') !== carrierFilter) {
        return;
      }

      const exp = expectationsByOrderId.get(order.id);
      if (!exp) return;

      if (exp.isAlreadySettled) {
        alreadySettledCount += 1;
        return;
      }

      if (exp.isPrepaidOrPos || isOrderCancelledOrReturned(order)) {
        return;
      }

      if (matchedOrderIdsInSheets.has(order.id)) {
        return;
      }

      const trackingDisplay =
        order.waybillNumber ||
        order.bostaTrackingNumber ||
        order.turboTrackingNumber ||
        order.orderNumber ||
        order.id;

      if (isOrderDeliveredStatus(order) || order.paymentStatus === 'مدفوع') {
        uncollectedDelivered.push({
          id: `missing_${order.id}`,
          order,
          category: 'uncollected_delivered',
          expectation: exp,
          daysElapsed: exp.daysElapsed,
          trackingDisplay,
          reasonSummary:
            uploadedFiles.length > 0
              ? 'حالة الأوردر مسلّم بالطلبات ولم يظهر في أي من الشيتات المرفوعة ولا في الدفعات السابقة'
              : 'أوردر مسلّم بالطلبات ولم يتم تسوية تحصيله أو ربطه بأي دفعة تحويل بعد'
        });
      } else if (['تم_الارسال', 'قيد_الشحن', 'مؤجل', 'مجدول'].includes(order.status)) {
        if (exp.daysElapsed >= graceDaysForInTransit) {
          inTransitOverdue.push({
            id: `overdue_${order.id}`,
            order,
            category: 'in_transit_overdue',
            expectation: exp,
            daysElapsed: exp.daysElapsed,
            trackingDisplay,
            reasonSummary: `مضى ${exp.daysElapsed} يوم في الشحن بدون تسليم أو ارتجاع أو ظهور في كشف التحويل`
          });
        } else {
          healthyInTransitCount += 1;
        }
      }
    });

    uncollectedDelivered.sort(
      (a, b) => b.daysElapsed - a.daysElapsed || b.expectation.expectedNetPayout - a.expectation.expectedNetPayout
    );
    inTransitOverdue.sort(
      (a, b) => b.daysElapsed - a.daysElapsed || b.expectation.expectedNetPayout - a.expectation.expectedNetPayout
    );
  }

  const translateBostaNumericStatus = (rawStatus: string): string => {
    const clean = rawStatus.trim();
    if (clean === '45') return 'Delivered (45)';
    if (clean === '46') return 'مرتجع للراسل / RTO (46)';
    if (clean === '47') return 'استثناء / مشكلة توصيل (47)';
    if (clean === '48') return 'منتهي / ملغي (48)';
    if (clean === '49') return 'ملغي من العميل (49)';
    if (clean === '60') return 'مفقود / تعويض (60)';
    return clean || '-';
  };

  const rawCompensations: CompensationSheetEntry[] = [];
  const seenCompKeys = new Set<string>();
  compensationFiles.forEach(file => {
    file.rows.forEach(entry => {
      const raw = entry.raw;
      const orderId = normalizeTrackingCode(
        pickCell(raw, undefined, ['order id', 'tracking number', 'tracking'])
      );
      const compAmt = parseNumericCell(
        pickCell(raw, undefined, ['compensation amount', 'amount', 'قيمة التعويض'])
      );
      const compId = normalizeTrackingCode(
        pickCell(raw, undefined, ['compensation id', 'رقم التعويض'])
      );
      const compDate = formatSheetDateCell(
        pickCell(raw, undefined, ['compensation date', 'date', 'تاريخ التعويض'])
      );
      const cashoutId = normalizeTrackingCode(
        pickCell(raw, undefined, ['cash-out id', 'cashout id', 'رقم التحويل'])
      );
      if (!orderId && !compId && compAmt === 0) return;

      const compDedupeKey = `${compId || orderId}|${orderId}|${compAmt}`;
      if (seenCompKeys.has(compDedupeKey)) return;
      seenCompKeys.add(compDedupeKey);

      const orderRef = normalizeTrackingCode(
        pickCell(raw, undefined, ['order reference', 'business reference'])
      );
      const orderType = String(pickCell(raw, undefined, ['order type', 'type']) || '').trim();
      const orderStatus = String(pickCell(raw, undefined, ['order status', 'status']) || '').trim();
      const brandName = String(
        pickCell(raw, undefined, ['business name', 'brand name', 'البراند']) || ''
      ).trim();
      const customerName = String(
        pickCell(raw, undefined, ['customer name', 'consignee name', 'اسم العميل']) || ''
      ).trim();
      const customerPhone = normalizePhoneKey(
        pickCell(raw, undefined, ['customer phone', 'consignee phone', 'phone'])
      );
      const packageDescription = String(
        pickCell(raw, undefined, ['package description', 'description']) || ''
      ).trim();
      const packageSize = String(pickCell(raw, undefined, ['package size']) || '').trim();
      const pickupCity = String(pickCell(raw, undefined, ['pickup city']) || '').trim();
      const dropoffCity = String(pickCell(raw, undefined, ['dropoff city']) || '').trim();
      const completedAt = formatSheetDateCell(pickCell(raw, undefined, ['completed at']));
      const confirmedAt = formatSheetDateCell(pickCell(raw, undefined, ['confirmed at']));

      let matchedOrder: Order | null = null;
      if (matchWithStoreOrders) {
        if (orderId && waybillMap.has(orderId)) matchedOrder = waybillMap.get(orderId)!;
        else if (orderId && orderNumberMap.has(orderId)) matchedOrder = orderNumberMap.get(orderId)!;
        else if (orderRef && orderNumberMap.has(orderRef)) matchedOrder = orderNumberMap.get(orderRef)!;
        else if (customerPhone) {
          const candidates = phoneOrdersMap.get(customerPhone) || [];
          if (candidates.length === 1) matchedOrder = candidates[0];
        }
      }

      rawCompensations.push({
        id: `${file.id}_comp_${entry.rowIndex}`,
        fileName: file.fileName,
        rowIndex: entry.rowIndex,
        orderId: orderId || '-',
        orderReference: orderRef || undefined,
        orderType: orderType || '-',
        orderStatus: orderStatus || '-',
        orderStatusLabel: translateBostaNumericStatus(orderStatus),
        compensationId: compId || '-',
        compensationAmount: compAmt,
        preVatEquivalent: compAmt > 0 ? Math.round((compAmt / 1.14) * 100) / 100 : undefined,
        compensationDate: compDate,
        cashoutId: cashoutId || undefined,
        brandName: brandName || undefined,
        customerName: customerName || undefined,
        customerPhone: customerPhone || undefined,
        packageDescription: packageDescription || undefined,
        packageSize: packageSize || undefined,
        pickupCity: pickupCity || undefined,
        dropoffCity: dropoffCity || undefined,
        completedAt: completedAt || undefined,
        confirmedAt: confirmedAt || undefined,
        matchedOrder,
        isPaidOut: Boolean(cashoutId)
      });
    });
  });

  const rawPickupRequests: PickupRequestAuditEntry[] = [];
  const pickupEntryById = new Map<string, PickupRequestAuditEntry>();
  const sortedPickupFiles = [...pickupFiles].sort((a, b) => {
    const aDetailed = a.headers.some(h => h.trim().toLowerCase() === 'received') ? 1 : 0;
    const bDetailed = b.headers.some(h => h.trim().toLowerCase() === 'received') ? 1 : 0;
    return bDetailed - aDetailed;
  });

  sortedPickupFiles.forEach(file => {
    const hasReceivedCol = file.headers.some(h => h.trim().toLowerCase() === 'received');
    const hasScannedCol = file.headers.some(h => h.trim().toLowerCase() === 'scanned');
    const hasConfirmedCol = file.headers.some(h => h.trim().toLowerCase() === 'confirmed by business');

    file.rows.forEach(entry => {
      const raw = entry.raw;
      const pickupId = normalizeTrackingCode(pickCell(raw, undefined, ['pickup id']));
      if (!pickupId) return;

      const brandName = String(pickCell(raw, undefined, ['business name', 'brand name']) || '').trim();
      const businessTier = String(pickCell(raw, undefined, ['business tier']) || '').trim();
      const contactName = String(pickCell(raw, undefined, ['contact name']) || '').trim();
      const contactNumber = normalizePhoneKey(pickCell(raw, undefined, ['contact number']));
      const addressLine = String(pickCell(raw, undefined, ['address line']) || '').trim();
      const city = String(pickCell(raw, undefined, ['city']) || '').trim();
      const zone = String(pickCell(raw, undefined, ['zone']) || '').trim();
      const scheduledDate = formatSheetDateCell(pickCell(raw, undefined, ['scheduled date']));
      const creationDate = formatSheetDateCell(pickCell(raw, undefined, ['creation date']));
      const assignedDate = formatSheetDateCell(pickCell(raw, undefined, ['assigned date']));
      const firstPickedUpRaw = pickCell(raw, undefined, ['first picked up date']);
      const firstPickedUpDate = formatSheetDateCell(firstPickedUpRaw);
      const attemptRaw = pickCell(raw, undefined, ['attempt date']);
      const attemptDate = formatSheetDateCell(attemptRaw);
      const attemptEpochSec =
        parseSheetTimestampEpochSec(attemptRaw) ?? parseSheetTimestampEpochSec(firstPickedUpRaw);
      const lastUpdateDate = formatSheetDateCell(pickCell(raw, undefined, ['last update date']));
      const hubName = String(pickCell(raw, undefined, ['hub name']) || '').trim();
      const firstMileDistrictCode = String(pickCell(raw, undefined, ['first mile district code']) || '').trim();
      const starName = String(pickCell(raw, undefined, ['star name']) || '').trim();
      const starPhone = normalizePhoneKey(pickCell(raw, undefined, ['star phone']));
      const parcelType = String(pickCell(raw, undefined, ['parcel type']) || '').trim();
      const repetition = String(pickCell(raw, undefined, ['repetition']) || '').trim();
      const noOfSchedulings = String(pickCell(raw, undefined, ['no. of schedulings']) || '').trim();
      const firstPickupRaw = String(pickCell(raw, undefined, ['first pickup']) || '').trim().toUpperCase();
      const isFirstPickup = firstPickupRaw === 'TRUE';
      const newPickupId = normalizeTrackingCode(pickCell(raw, undefined, ['new pickup id']));
      const oldPickupId = normalizeTrackingCode(pickCell(raw, undefined, ['old pickup id']));
      const status = String(pickCell(raw, undefined, ['status']) || '').trim();
      const requestedCount = parseNumericCell(pickCell(raw, undefined, ['requested', 'number of parcels']));
      const pickedUpCount = parseNumericCell(pickCell(raw, undefined, ['picked up', 'no. of deliveries']));
      const scannedCount = hasScannedCol ? parseNumericCell(pickCell(raw, undefined, ['scanned'])) : undefined;
      const receivedCount = hasReceivedCol ? parseNumericCell(pickCell(raw, undefined, ['received'])) : undefined;
      const confirmedCount = hasConfirmedCol
        ? parseNumericCell(pickCell(raw, undefined, ['confirmed by business']))
        : undefined;
      const sampleTn = normalizeTrackingCode(pickCell(raw, undefined, ['tns. of deliveries', 'tn']));
      const excRaw = String(pickCell(raw, undefined, ['exception reason']) || '').trim();
      const exceptionReason = excRaw && excRaw !== '<nil>' ? excRaw : undefined;
      const notesRaw = String(pickCell(raw, undefined, ['notes']) || '').trim();
      const notes = notesRaw && notesRaw !== 'N/A' ? notesRaw : undefined;

      const existingEntry = pickupEntryById.get(pickupId);
      if (existingEntry) {
        if (!existingEntry.businessTier && businessTier) existingEntry.businessTier = businessTier;
        if (!existingEntry.firstPickedUpDate && firstPickedUpDate) existingEntry.firstPickedUpDate = firstPickedUpDate;
        if (!existingEntry.noOfSchedulings && noOfSchedulings) existingEntry.noOfSchedulings = noOfSchedulings;
        if (!existingEntry.newPickupId && newPickupId) existingEntry.newPickupId = newPickupId;
        if (!existingEntry.oldPickupId && oldPickupId) existingEntry.oldPickupId = oldPickupId;
        if (!existingEntry.parcelType && parcelType) existingEntry.parcelType = parcelType;
        if (!existingEntry.addressLine && addressLine) existingEntry.addressLine = addressLine;
        if (!existingEntry.firstMileDistrictCode && firstMileDistrictCode) {
          existingEntry.firstMileDistrictCode = firstMileDistrictCode;
        }
        if (!existingEntry.assignedDate && assignedDate) existingEntry.assignedDate = assignedDate;
        if (!existingEntry.isFirstPickup && isFirstPickup) existingEntry.isFirstPickup = true;
        if (
          newPickupId ||
          oldPickupId ||
          (noOfSchedulings && !/^(first|1)$/i.test(noOfSchedulings))
        ) {
          existingEntry.isRescheduledOrDelayed = true;
        }
        return;
      }

      const minFreePickup = Math.max(1, zoneRates.minFreePickupShipments ?? 3);
      const isCanceled = status.toLowerCase().includes('cancel');
      const variancePickedVsReceived =
        typeof receivedCount === 'number' && !isCanceled
          ? Math.max(0, pickedUpCount - receivedCount)
          : 0;
      const variancePickedVsConfirmed =
        typeof confirmedCount === 'number' && !isCanceled && pickedUpCount > confirmedCount
          ? Math.max(0, pickedUpCount - confirmedCount)
          : 0;

      let pickupDelayDays = 0;
      if (
        !isCanceled &&
        scheduledDate &&
        attemptDate &&
        /^\d{4}-\d{2}-\d{2}$/.test(scheduledDate) &&
        /^\d{4}-\d{2}-\d{2}$/.test(attemptDate)
      ) {
        pickupDelayDays = Math.max(
          0,
          Math.floor(
            (Date.parse(`${attemptDate}T00:00:00Z`) - Date.parse(`${scheduledDate}T00:00:00Z`)) / 86400000
          )
        );
      }
      const isRescheduledOrDelayed = Boolean(
        newPickupId ||
          oldPickupId ||
          (noOfSchedulings && !/^(first|1)$/i.test(noOfSchedulings)) ||
          pickupDelayDays >= 1
      );

      const isSmallPickupFeeRisk =
        !isCanceled && !isFirstPickup && pickedUpCount > 0 && pickedUpCount < minFreePickup;

      let alertFlag: PickupRequestAuditEntry['alertFlag'] = 'ok';
      let reasonSummary = `تم استلام ${pickedUpCount} طرد بنجاح`;
      if (isFirstPickup && !isCanceled) {
        reasonSummary += ' · (أول بيك أب معفى First Pickup)';
      }
      if (isCanceled) {
        alertFlag = 'canceled';
        reasonSummary = exceptionReason ? `ملغي (${exceptionReason})` : 'تم إلغاء طلب البيك أب';
      } else if (typeof receivedCount === 'number' && pickedUpCount > 0 && receivedCount === 0) {
        alertFlag = 'pending_hub_receipt';
        reasonSummary = `المندوب أخذ ${pickedUpCount} طرد ولم يُسجل استلامها في الفرع بعد (Received = 0)`;
      } else if (variancePickedVsReceived > 0) {
        alertFlag = 'variance_gap';
        reasonSummary = `فرق استلام: المندوب أخذ ${pickedUpCount} طرد والمسجل مستلم بالفرع ${receivedCount} فقط (فارق ${variancePickedVsReceived})`;
      } else if (variancePickedVsConfirmed > 0) {
        alertFlag = 'variance_gap';
        reasonSummary = `فرق تأكيد التاجر (Confirmed By Business): المسحوب ${pickedUpCount} طرد والمؤكد من التاجر ${confirmedCount} فقط (فارق ${variancePickedVsConfirmed})`;
      } else if (isSmallPickupFeeRisk) {
        alertFlag = 'small_pickup_fee_risk';
        reasonSummary = `بيك أب بعدد قليل (${pickedUpCount} أقل من ${minFreePickup} شحنات) — تخضع لرسوم البيك أب إذا تم خصمها`;
      }
      if (isRescheduledOrDelayed && !isCanceled) {
        reasonSummary += pickupDelayDays >= 1 ? ` · تأخر سحب المندوب ${pickupDelayDays} يوم` : ' · تمت إعادة جدولته';
      }

      const newEntry: PickupRequestAuditEntry = {
        id: `${file.id}_pu_${pickupId}_${entry.rowIndex}`,
        fileName: file.fileName,
        rowIndex: entry.rowIndex,
        pickupId,
        scheduledDate,
        creationDate,
        assignedDate: assignedDate || undefined,
        firstPickedUpDate: firstPickedUpDate || undefined,
        attemptDate: attemptDate || undefined,
        attemptEpochSec,
        lastUpdateDate: lastUpdateDate || undefined,
        brandName: brandName || undefined,
        businessTier: businessTier || undefined,
        contactName: contactName || undefined,
        contactNumber: contactNumber || undefined,
        addressLine: addressLine || undefined,
        city: city || undefined,
        zone: zone || undefined,
        hubName: hubName || undefined,
        firstMileDistrictCode: firstMileDistrictCode || undefined,
        starName: starName || undefined,
        starPhone: starPhone || undefined,
        parcelType: parcelType || undefined,
        repetition: repetition || undefined,
        noOfSchedulings: noOfSchedulings || undefined,
        isFirstPickup: isFirstPickup || undefined,
        newPickupId: newPickupId || undefined,
        oldPickupId: oldPickupId || undefined,
        status,
        requestedCount,
        pickedUpCount,
        scannedCount,
        receivedCount,
        confirmedCount,
        sampleTrackingNumber: sampleTn || undefined,
        exceptionReason,
        notes,
        variancePickedVsReceived,
        variancePickedVsConfirmed: variancePickedVsConfirmed || undefined,
        isSmallPickupFeeRisk,
        isRescheduledOrDelayed: isRescheduledOrDelayed || undefined,
        pickupDelayDays: pickupDelayDays > 0 ? pickupDelayDays : undefined,
        alertFlag,
        reasonSummary
      };
      pickupEntryById.set(pickupId, newEntry);
      rawPickupRequests.push(newEntry);
    });
  });

  // Cross-audit every Pickup Fees deduction (-70 EGP etc.) in Transactions against Pickup Requests & Deliveries Export
  const minFreePickupShipments = Math.max(1, zoneRates.minFreePickupShipments ?? 3);
  const toUtcDayIndex = (ymd?: string): number | null => {
    if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
    const ms = Date.parse(`${ymd}T00:00:00Z`);
    return Number.isFinite(ms) ? Math.floor(ms / 86400000) : null;
  };

  // Pre-aggregate Deliveries_Export picked-up counts by pickedUpDate (fallback when Pickup Requests is missing or doesn't cover that date)
  const deliveriesPickedCountByDay = new Map<number, { date: string; count: number }>();
  bostaOpMetaByKey.forEach(meta => {
    const dayIdx = toUtcDayIndex(meta.pickedUpDate);
    if (dayIdx === null) return;
    const cur = deliveriesPickedCountByDay.get(dayIdx);
    if (cur) {
      cur.count += 1;
    } else {
      deliveriesPickedCountByDay.set(dayIdx, { date: meta.pickedUpDate, count: 1 });
    }
  });

  const pickupFeeAudits: PickupFeeAuditEntry[] = [];
  const consumedSmallPickupIds = new Set<string>();
  const pickupFeeTxRows = ledgerRows.filter(
    r => r.category.toLowerCase().includes('pickup fee') && r.amount < 0
  );

  pickupFeeTxRows.forEach(tx => {
    const feeAmount = Math.round(Math.abs(tx.amount) * 100) / 100;
    const txDay = toUtcDayIndex(tx.date);

    // 1) Try matching non-canceled Pickup Requests within [txDate - 2 days .. txDate]
    const scoredCandidates: Array<{
      entry: PickupRequestAuditEntry;
      score: number;
      effectiveCount: number;
    }> = [];

    if (txDay !== null && rawPickupRequests.length > 0) {
      rawPickupRequests.forEach(p => {
        if (p.status.toLowerCase().includes('cancel')) return;
        const effectiveCount = Math.max(
          p.pickedUpCount || 0,
          p.scannedCount ?? 0,
          p.receivedCount ?? 0,
          p.confirmedCount ?? 0
        );
        if (effectiveCount <= 0 && !p.status.toLowerCase().includes('pick')) return;

        let bestScore: number | null = null;
        const luDay = toUtcDayIndex(p.lastUpdateDate);
        if (luDay !== null) {
          const diff = txDay - luDay;
          if (diff === 0) bestScore = 0;
          else if (diff === 1) bestScore = 1;
        }
        const opDay = toUtcDayIndex(p.attemptDate || p.scheduledDate);
        if (opDay !== null) {
          const diff = txDay - opDay;
          if (diff >= 0 && diff <= 2) {
            const s = diff <= 1 ? 1 : 2;
            if (bestScore === null || s < bestScore) bestScore = s;
          }
        }
        if (bestScore !== null) {
          scoredCandidates.push({ entry: p, score: bestScore, effectiveCount });
        }
      });
    }

    if (scoredCandidates.length > 0) {
      const minScore = Math.min(...scoredCandidates.map(c => c.score));
      const tier = scoredCandidates.filter(c => c.score === minScore);
      const validSmallMatch = tier.find(
        c =>
          !consumedSmallPickupIds.has(c.entry.pickupId) &&
          !c.entry.isFirstPickup &&
          c.effectiveCount > 0 &&
          c.effectiveCount < minFreePickupShipments
      );

      if (validSmallMatch) {
        const p = validSmallMatch.entry;
        consumedSmallPickupIds.add(p.pickupId);
        p.chargedPickupFee = feeAmount;
        p.chargedTxId = tx.transactionId;
        p.chargedCashoutId = tx.cashoutId;
        p.pickupFeeVerdict = 'valid_under_limit';
        p.reasonSummary = `تم خصم ${feeAmount.toLocaleString('en-US')} ج.م رسوم بيك أب (حركة ${tx.transactionId}) — خصم سليم لأن عدد الشحنات ${validSmallMatch.effectiveCount} (< ${minFreePickupShipments} شحنات)`;

        pickupFeeAudits.push({
          id: `pf_audit_${tx.transactionId}`,
          transactionId: tx.transactionId,
          txDate: tx.date,
          feeAmount,
          cashoutId: tx.cashoutId,
          cashoutDate: tx.cashoutDate,
          cashoutAmount: tx.cashoutAmount,
          matchedSource: 'pickup_requests',
          matchedPickupIds: [p.pickupId],
          pickupDates: [p.attemptDate || p.scheduledDate || p.lastUpdateDate || tx.date],
          shipmentsPickedCount: validSmallMatch.effectiveCount,
          scannedCount: p.scannedCount,
          receivedCount: p.receivedCount,
          requestedCount: p.requestedCount,
          minRequiredForFree: minFreePickupShipments,
          verdict: 'valid_under_limit',
          overchargeAmount: 0,
          reasonSummary: `خصم سليم (-${feeAmount.toLocaleString('en-US')} ج.م): طلب بيك أب #${p.pickupId} تم سحب ${validSmallMatch.effectiveCount} شحنة فقط (أقل من الحد المجاني ${minFreePickupShipments} شحنات).`
        });
        return;
      }

      // Otherwise, either First Pickup = TRUE (exempt) OR EVERY matched pickup in this window had >= minFreePickupShipments -> WRONGFUL DEDUCTION!
      const sortedOver = [...tier].sort((a, b) => a.effectiveCount - b.effectiveCount);
      const primary = sortedOver[0];
      const p = primary.entry;
      p.chargedPickupFee = feeAmount;
      p.chargedTxId = tx.transactionId;
      p.chargedCashoutId = tx.cashoutId;
      p.pickupFeeVerdict = 'wrongful_deduction';
      p.alertFlag = 'wrongful_pickup_fee';
      p.reasonSummary = p.isFirstPickup
        ? `خصم بيك أب خاطئ (-${feeAmount.toLocaleString('en-US')} ج.م في حركة ${tx.transactionId}): الشيت يثبت أنه أول طلب بيك أب (First Pickup = TRUE) ومعفى من الرسوم!`
        : `خصم بيك أب خاطئ (-${feeAmount.toLocaleString('en-US')} ج.م في حركة ${tx.transactionId}${tx.cashoutId ? ` · دفعة ${tx.cashoutId}` : ''}): المندوب سحب ${primary.effectiveCount} شحنات (≥ ${minFreePickupShipments} الحد المجاني — مستحق الاسترداد!)`;

      pickupFeeAudits.push({
        id: `pf_audit_${tx.transactionId}`,
        transactionId: tx.transactionId,
        txDate: tx.date,
        feeAmount,
        cashoutId: tx.cashoutId,
        cashoutDate: tx.cashoutDate,
        cashoutAmount: tx.cashoutAmount,
        matchedSource: 'pickup_requests',
        matchedPickupIds: sortedOver.map(c => c.entry.pickupId),
        pickupDates: Array.from(
          new Set(sortedOver.map(c => c.entry.attemptDate || c.entry.scheduledDate || tx.date))
        ),
        shipmentsPickedCount: primary.effectiveCount,
        scannedCount: p.scannedCount,
        receivedCount: p.receivedCount,
        requestedCount: p.requestedCount,
        minRequiredForFree: minFreePickupShipments,
        verdict: 'wrongful_deduction',
        overchargeAmount: feeAmount,
        reasonSummary: p.isFirstPickup
          ? `خصم خاطئ مستحق الاسترداد (+${feeAmount.toLocaleString('en-US')} ج.م): طلب بيك أب #${p.pickupId} مسجل كـ First Pickup (أول بيك أب مجاني) ومع ذلك خصمت بوسطة -${feeAmount.toLocaleString('en-US')} ج.م!`
          : `خصم خاطئ مستحق الاسترداد (+${feeAmount.toLocaleString('en-US')} ج.م): طلب بيك أب #${sortedOver.map(c => c.entry.pickupId).join(' / ')} تم فيه سحب ${primary.effectiveCount} شحنات (الحد المجاني ≥ ${minFreePickupShipments} شحنات) ومع ذلك خصمت بوسطة -${feeAmount.toLocaleString('en-US')} ج.م!`
      });
      return;
    }

    // 2) Fallback: check Deliveries_Export Picked-Up Date counts in [txDay - 1 .. txDay]
    if (txDay !== null) {
      const candidateDays = [txDay - 1, txDay, txDay - 2]
        .map(d => deliveriesPickedCountByDay.get(d))
        .filter((x): x is { date: string; count: number } => Boolean(x));

      if (candidateDays.length > 0) {
        const bestDeliv = [...candidateDays].sort((a, b) => b.count - a.count)[0];
        if (bestDeliv.count >= minFreePickupShipments) {
          pickupFeeAudits.push({
            id: `pf_audit_${tx.transactionId}`,
            transactionId: tx.transactionId,
            txDate: tx.date,
            feeAmount,
            cashoutId: tx.cashoutId,
            cashoutDate: tx.cashoutDate,
            cashoutAmount: tx.cashoutAmount,
            matchedSource: 'deliveries_export',
            matchedPickupIds: [],
            pickupDates: [bestDeliv.date],
            shipmentsPickedCount: bestDeliv.count,
            minRequiredForFree: minFreePickupShipments,
            verdict: 'wrongful_deduction',
            overchargeAmount: feeAmount,
            reasonSummary: `خصم خاطئ مستحق الاسترداد (+${feeAmount.toLocaleString('en-US')} ج.م): وفق شيت الشحنات، تم تسليم ${bestDeliv.count} شحنات للمندوب بتاريخ ${bestDeliv.date} (≥ ${minFreePickupShipments} شحنات مجانية)!`
          });
          return;
        }
        pickupFeeAudits.push({
          id: `pf_audit_${tx.transactionId}`,
          transactionId: tx.transactionId,
          txDate: tx.date,
          feeAmount,
          cashoutId: tx.cashoutId,
          cashoutDate: tx.cashoutDate,
          cashoutAmount: tx.cashoutAmount,
          matchedSource: 'deliveries_export',
          matchedPickupIds: [],
          pickupDates: [bestDeliv.date],
          shipmentsPickedCount: bestDeliv.count,
          minRequiredForFree: minFreePickupShipments,
          verdict: 'valid_under_limit',
          overchargeAmount: 0,
          reasonSummary: `خصم سليم (-${feeAmount.toLocaleString('en-US')} ج.م): شيت الشحنات يظهر ${bestDeliv.count} شحنة فقط بتاريخ ${bestDeliv.date} (أقل من ${minFreePickupShipments}).`
        });
        return;
      }
    }

    // 3) Could not verify because neither Pickup Requests nor Deliveries covered that date
    pickupFeeAudits.push({
      id: `pf_audit_${tx.transactionId}`,
      transactionId: tx.transactionId,
      txDate: tx.date,
      feeAmount,
      cashoutId: tx.cashoutId,
      cashoutDate: tx.cashoutDate,
      cashoutAmount: tx.cashoutAmount,
      matchedSource: 'none',
      matchedPickupIds: [],
      pickupDates: [],
      shipmentsPickedCount: 0,
      minRequiredForFree: minFreePickupShipments,
      verdict: 'unverified_no_pickup_sheet',
      overchargeAmount: 0,
      reasonSummary: `خصم بيك أب -${feeAmount.toLocaleString('en-US')} ج.م بتاريخ ${tx.date}: ارفع شيت Pickup Requests الذي يغطي هذا التاريخ للتحقق من عدد الشحنات.`
    });
  });

  const normalizeBrandKey = (name?: string): string =>
    (name || '')
      .trim()
      .replace(/[أإآ]/g, 'ا')
      .replace(/\s+/g, ' ')
      .toLowerCase();

  // Brand Family normalization uses exported module-level getBrandFamilyMeta

  // Generalized Cross-Brand Pickup & Return-Address Swap Detector (100% Data-Driven from Sheets)
  const normalizeWarehouseAddrKey = (addr?: string, contact?: string): string => {
    const base = (addr || contact || '')
      .trim()
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[.,،\-_/\\()]+/g, ' ')
      .replace(/\s+/g, ' ')
      .toLowerCase()
      .trim();
    return base;
  };

  type BostaOpMetaItem = typeof bostaOpMetaByKey extends Map<string, infer V> ? V : never;

  // 1) Index non-deleted Deliveries_Export shipments by exact Picked-Up timestamp (in seconds) and by date
  const deliveriesByEpochSec = new Map<number, BostaOpMetaItem[]>();
  const deliveriesByDateAndFamily = new Map<string, Map<string, BostaOpMetaItem[]>>();
  bostaOpMetaByKey.forEach(op => {
    const delLow = (op.deliveryState || '').toLowerCase();
    if (delLow.includes('deleted')) return;
    if (typeof op.pickedUpEpochSec === 'number') {
      const list = deliveriesByEpochSec.get(op.pickedUpEpochSec) || [];
      list.push(op);
      deliveriesByEpochSec.set(op.pickedUpEpochSec, list);
    }
    const dt = op.pickedUpDate;
    if (!dt) return;
    const bf = getBrandFamilyMeta(op.brandName);
    if (!bf.key) return;
    let dayMap = deliveriesByDateAndFamily.get(dt);
    if (!dayMap) {
      dayMap = new Map();
      deliveriesByDateAndFamily.set(dt, dayMap);
    }
    const list = dayMap.get(bf.key) || [];
    list.push(op);
    dayMap.set(bf.key, list);
  });

  // 2) Link each Pickup Request to its exact Deliveries batch via Sample TN's Picked-Up timestamp or Attempt Date timestamp (±15 seconds)
  const pickupDeliveriesBatchById = new Map<string, BostaOpMetaItem[]>();
  const pickupBatchBrandCountsById = new Map<string, Map<string, { count: number; label: string }>>();

  rawPickupRequests.forEach(p => {
    const bf = getBrandFamilyMeta(p.brandName);
    p.brandFamily = bf.label || undefined;
    const sampleOp = p.sampleTrackingNumber ? bostaOpMetaByKey.get(p.sampleTrackingNumber) : undefined;
    if (sampleOp?.brandName) {
      p.sampleTrackingBrand = sampleOp.brandName;
    }

    const isCanceled = p.status.toLowerCase().includes('cancel');
    if (isCanceled || p.pickedUpCount <= 0) return;

    const anchorSec = sampleOp?.pickedUpEpochSec ?? p.attemptEpochSec ?? null;
    const batchMap = new Map<string, BostaOpMetaItem>();
    if (sampleOp && !(sampleOp.deliveryState || '').toLowerCase().includes('deleted')) {
      batchMap.set(sampleOp.trackingKey, sampleOp);
    }
    if (anchorSec !== null) {
      deliveriesByEpochSec.forEach((opsAtSec, sec) => {
        if (Math.abs(sec - anchorSec) <= 15) {
          opsAtSec.forEach(op => batchMap.set(op.trackingKey, op));
        }
      });
    }
    const batch = Array.from(batchMap.values());
    if (batch.length > 0) {
      pickupDeliveriesBatchById.set(p.pickupId, batch);
      const bCounts = new Map<string, { count: number; label: string }>();
      batch.forEach(op => {
        const obf = getBrandFamilyMeta(op.brandName);
        if (!obf.key) return;
        const prev = bCounts.get(obf.key) || { count: 0, label: obf.label };
        prev.count += 1;
        bCounts.set(obf.key, prev);
      });
      pickupBatchBrandCountsById.set(p.pickupId, bCounts);
    }
  });

  // 3) Pre-detect same-day inverse-count swapped pickup pairs (e.g., PickedUp_A == Confirmed_B && PickedUp_B == Confirmed_A at two different warehouses)
  // so swapped days never pollute warehouse brand learning!
  const activePickupsByDate = new Map<string, PickupRequestAuditEntry[]>();
  rawPickupRequests.forEach(p => {
    if (p.status.toLowerCase().includes('cancel') || p.pickedUpCount <= 0) return;
    const dayKey = p.attemptDate || p.firstPickedUpDate || p.scheduledDate;
    if (!dayKey) return;
    const arr = activePickupsByDate.get(dayKey) || [];
    arr.push(p);
    activePickupsByDate.set(dayKey, arr);
  });

  const preDetectedInverseSwapIds = new Set<string>();
  activePickupsByDate.forEach(dayPickups => {
    for (let i = 0; i < dayPickups.length; i++) {
      const a = dayPickups[i];
      const whA = normalizeWarehouseAddrKey(a.addressLine, a.contactName || a.contactNumber);
      if (!whA) continue;
      for (let j = i + 1; j < dayPickups.length; j++) {
        const b = dayPickups[j];
        const whB = normalizeWarehouseAddrKey(b.addressLine, b.contactName || b.contactNumber);
        if (!whB || whA === whB) continue;
        const inverseCountSwap =
          typeof a.confirmedCount === 'number' &&
          typeof b.confirmedCount === 'number' &&
          a.pickedUpCount > 0 &&
          b.pickedUpCount > 0 &&
          a.pickedUpCount !== b.pickedUpCount &&
          a.pickedUpCount === b.confirmedCount &&
          b.pickedUpCount === a.confirmedCount;
        if (inverseCountSwap) {
          preDetectedInverseSwapIds.add(a.pickupId);
          preDetectedInverseSwapIds.add(b.pickupId);
        }
      }
    }
  });

  // 4) Learn Warehouse <-> Brand associations purely from the sheets:
  //    - Every Brand Name found inside a clean pickup's matched Deliveries batch (e.g. "إن تولز للعدد" + "العربي تولز للعدد" picked up together in #35350408 and #14389102) is automatically learned as a resident brand of that warehouse!
  //    - Clean pickup Business Name rows also vote for their warehouse.
  interface WarehouseBrandStat {
    warehouseKey: string;
    addressDisplay: string;
    contactDisplay: string;
    brandVotes: Map<string, { weight: number; parcelCount: number; label: string; latestDate: string }>;
  }
  const warehouseStatsMap = new Map<string, WarehouseBrandStat>();

  rawPickupRequests.forEach(p => {
    const isCanceled = p.status.toLowerCase().includes('cancel');
    if (isCanceled || p.pickedUpCount <= 0) return;

    const whKey = normalizeWarehouseAddrKey(p.addressLine, p.contactName || p.contactNumber);
    if (!whKey) return;

    const contactStr = [p.contactName, p.contactNumber].filter(Boolean).join(' · ');
    let stat = warehouseStatsMap.get(whKey);
    if (!stat) {
      stat = {
        warehouseKey: whKey,
        addressDisplay: p.addressLine || p.hubName || contactStr || whKey,
        contactDisplay: contactStr,
        brandVotes: new Map()
      };
      warehouseStatsMap.set(whKey, stat);
    }
    if (p.addressLine && p.addressLine.length > stat.addressDisplay.length) {
      stat.addressDisplay = p.addressLine;
    }
    if (contactStr && !stat.contactDisplay) {
      stat.contactDisplay = contactStr;
    }

    // Skip pickups that are part of an inverse-count swap so swapped parcels don't vote for the wrong warehouse
    if (preDetectedInverseSwapIds.has(p.pickupId)) return;

    const pickupDay = p.attemptDate || p.firstPickedUpDate || p.scheduledDate || p.creationDate || '';
    const batchBrands = pickupBatchBrandCountsById.get(p.pickupId);
    const recBf = getBrandFamilyMeta(p.brandName);
    const sampleBf = getBrandFamilyMeta(p.sampleTrackingBrand);

    const addVote = (familyKey: string, familyLabel: string, weight: number, parcels: number) => {
      if (!familyKey || weight <= 0) return;
      const prev = stat!.brandVotes.get(familyKey) || {
        weight: 0,
        parcelCount: 0,
        label: familyLabel,
        latestDate: pickupDay
      };
      prev.weight += weight;
      prev.parcelCount += parcels;
      if (pickupDay > prev.latestDate) prev.latestDate = pickupDay;
      stat!.brandVotes.set(familyKey, prev);
    };

    if (batchBrands && batchBrands.size > 0) {
      // Actual parcels picked up in this clean batch directly prove which brands operate out of this warehouse!
      batchBrands.forEach((bInfo, bKey) => {
        const matchesRec = recBf.key === bKey;
        const w = matchesRec ? 5 + bInfo.count : 3 + bInfo.count;
        addVote(bKey, bInfo.label, w, bInfo.count);
      });
    } else if (sampleBf.key && recBf.key && sampleBf.key === recBf.key) {
      addVote(recBf.key, recBf.label, 5, p.pickedUpCount);
    } else if (!sampleBf.key && recBf.key) {
      addVote(recBf.key, recBf.label, 1, p.pickedUpCount);
    }
  });

  // Fallback pass for warehouses that had zero clean votes
  rawPickupRequests.forEach(p => {
    const isCanceled = p.status.toLowerCase().includes('cancel');
    if (isCanceled || p.pickedUpCount <= 0) return;
    const whKey = normalizeWarehouseAddrKey(p.addressLine, p.contactName || p.contactNumber);
    const stat = whKey ? warehouseStatsMap.get(whKey) : undefined;
    if (!stat || stat.brandVotes.size > 0) return;
    const fb = getBrandFamilyMeta(p.sampleTrackingBrand || p.brandName);
    if (!fb.key) return;
    const pickupDay = p.attemptDate || p.firstPickedUpDate || p.scheduledDate || '';
    stat.brandVotes.set(fb.key, {
      weight: 1,
      parcelCount: p.pickedUpCount,
      label: fb.label,
      latestDate: pickupDay
    });
  });

  // Determine each Brand's Active Primary Home Warehouse (prioritizing most recent active warehouse date, then vote weight)
  const homeWarehouseByBrandFamily = new Map<
    string,
    {
      warehouseKey: string;
      addressDisplay: string;
      contactDisplay: string;
      weight: number;
      parcelCount: number;
      latestDate: string;
      brandLabel: string;
    }
  >();

  warehouseStatsMap.forEach((stat, whKey) => {
    stat.brandVotes.forEach((v, brandKey) => {
      const existing = homeWarehouseByBrandFamily.get(brandKey);
      if (
        !existing ||
        v.latestDate > existing.latestDate ||
        (v.latestDate === existing.latestDate && v.weight > existing.weight)
      ) {
        homeWarehouseByBrandFamily.set(brandKey, {
          warehouseKey: whKey,
          addressDisplay: stat.addressDisplay,
          contactDisplay: stat.contactDisplay,
          weight: v.weight,
          parcelCount: v.parcelCount,
          latestDate: v.latestDate,
          brandLabel: v.label
        });
      }
    });
  });

  // Determine each Warehouse's resident brands (brands whose active home is this warehouse, or that have repeated clean pickup history at this warehouse)
  const warehouseHomeBrandByKey = new Map<
    string,
    {
      familyKey: string;
      familyLabel: string;
      residentBrandKeys: Set<string>;
      residentBrandLabels: string[];
      addressDisplay: string;
      contactDisplay: string;
      weight: number;
      latestDate: string;
    }
  >();

  warehouseStatsMap.forEach((stat, whKey) => {
    let bestKey = '';
    let bestLabel = '';
    let bestWeight = -1;
    let bestDate = '';
    const residentKeys = new Set<string>();
    const residentLabels: string[] = [];

    // Sort brands at this warehouse by weight descending
    const sortedEntries = Array.from(stat.brandVotes.entries()).sort(
      (a, b) => b[1].weight - a[1].weight || b[1].latestDate.localeCompare(a[1].latestDate)
    );
    sortedEntries.forEach(([k, v]) => {
      if (v.weight > bestWeight || (v.weight === bestWeight && v.latestDate > bestDate)) {
        bestWeight = v.weight;
        bestKey = k;
        bestLabel = v.label;
        bestDate = v.latestDate;
      }
      const brandHome = homeWarehouseByBrandFamily.get(k);
      if (brandHome?.warehouseKey === whKey || v.weight >= 3) {
        residentKeys.add(k);
        if (!residentLabels.includes(v.label)) residentLabels.push(v.label);
      }
    });

    if (!bestKey) return;
    if (residentKeys.size === 0) {
      residentKeys.add(bestKey);
      residentLabels.push(bestLabel);
    }

    warehouseHomeBrandByKey.set(whKey, {
      familyKey: bestKey,
      familyLabel: residentLabels.join(' + '),
      residentBrandKeys: residentKeys,
      residentBrandLabels: residentLabels,
      addressDisplay: stat.addressDisplay,
      contactDisplay: stat.contactDisplay,
      weight: bestWeight,
      latestDate: bestDate
    });
  });

  rawPickupRequests.forEach(p => {
    const whKey = normalizeWarehouseAddrKey(p.addressLine, p.contactName || p.contactNumber);
    const whHome = whKey ? warehouseHomeBrandByKey.get(whKey) : undefined;
    if (whHome) {
      p.expectedWarehouseBrand = whHome.familyLabel;
    }
  });

  const allCrossBrandSwaps: CrossBrandPickupSwapAlert[] = [];
  const wrongReturnWarehouseNoteByTracking = new Map<string, string>();
  const swappedPickupIdsConsumed = new Set<string>();

  const buildReturnedItemsForPickupOrBrand = (paramsItem: {
    pickupId: string;
    dayKey: string;
    foreignBrandKeys: Set<string>;
    routedWarehouseAddress: string;
    routedWarehouseContact?: string;
    fallbackExpectedAddress: string;
    fallbackExpectedContact?: string;
  }): { totalCount: number; returnedItems: CrossBrandReturnedTrackingItem[] } => {
    // Prefer exact timestamp-matched Deliveries batch for this pickup; fallback to same-day Deliveries for those foreign brands
    const exactBatch = pickupDeliveriesBatchById.get(paramsItem.pickupId);
    let candidateOps: BostaOpMetaItem[] = [];
    if (exactBatch && exactBatch.length > 0) {
      candidateOps = exactBatch.filter(op =>
        paramsItem.foreignBrandKeys.has(getBrandFamilyMeta(op.brandName).key)
      );
    }
    if (candidateOps.length === 0) {
      const dayMap = deliveriesByDateAndFamily.get(paramsItem.dayKey);
      if (dayMap) {
        paramsItem.foreignBrandKeys.forEach(fk => {
          const list = dayMap.get(fk) || [];
          candidateOps.push(...list);
        });
      }
    }

    const returnedItems: CrossBrandReturnedTrackingItem[] = [];
    candidateOps.forEach(op => {
      const stLow = (op.deliveryState || '').toLowerCase();
      if (stLow.includes('canceled') || stLow.includes('cancelled') || stLow.includes('deleted')) return;
      const isAlreadyReturnedToOrigin =
        stLow.includes('returned to origin') ||
        stLow.includes('returned to business') ||
        stLow === 'returned';
      const isInTransitOrHub =
        !isAlreadyReturnedToOrigin &&
        (stLow.includes('returning') ||
          stLow.includes('return') ||
          stLow.includes('received at warehouse') ||
          stLow.includes('in transit') ||
          stLow.includes('exception') ||
          stLow.includes('hold') ||
          op.returnAttemptsCount > 0);
      if (!isAlreadyReturnedToOrigin && !isInTransitOrHub) return;

      const opBf = getBrandFamilyMeta(op.brandName);
      const opTrueHome = opBf.key ? homeWarehouseByBrandFamily.get(opBf.key) : undefined;
      const expAddr = opTrueHome?.addressDisplay || paramsItem.fallbackExpectedAddress;
      const expContact = opTrueHome?.contactDisplay || paramsItem.fallbackExpectedContact;

      returnedItems.push({
        trackingKey: op.trackingKey,
        actualBrandName: op.brandName,
        expectedReturnWarehouse: expAddr,
        expectedReturnContact: expContact,
        routedReturnWarehouse: paramsItem.routedWarehouseAddress,
        routedReturnContact: paramsItem.routedWarehouseContact,
        deliveryState: op.deliveryState,
        currentHub: op.currentHub || undefined,
        customerName: op.customerName || undefined,
        dropoffCity: op.dropoffCity || undefined,
        packageDescription: op.packageDescription || undefined,
        pickedUpDate: op.pickedUpDate || undefined,
        updatedAt: op.updatedAt || undefined,
        deliveredAt: op.deliveredAt || undefined,
        isAlreadyReturnedToOrigin,
        isInTransitOrHub
      });

      const dirNote = isAlreadyReturnedToOrigin
        ? `⚠️ مرتجع موجه لمخزن خاطئ: البوليصة تخص (${op.brandName}) وسُحبت في بيك أب تبدل مخزنه، لذا ارتجعت/تُسلم إلى (${paramsItem.routedWarehouseAddress}${
            paramsItem.routedWarehouseContact ? ` — ${paramsItem.routedWarehouseContact}` : ''
          }) بدلاً من مخزنها الأصلي (${expAddr})`
        : `⚠️ في طريق الإرجاع لمخزن خاطئ: تخص (${op.brandName}) ومتوجهة حالياً نحو (${paramsItem.routedWarehouseAddress}) بدلاً من (${expAddr})`;
      if (!wrongReturnWarehouseNoteByTracking.has(op.trackingKey)) {
        wrongReturnWarehouseNoteByTracking.set(op.trackingKey, dirNote);
      }
    });

    returnedItems.sort((a, b) => {
      if (a.isAlreadyReturnedToOrigin !== b.isAlreadyReturnedToOrigin) {
        return a.isAlreadyReturnedToOrigin ? -1 : 1;
      }
      return a.trackingKey.localeCompare(b.trackingKey);
    });

    return { totalCount: candidateOps.length, returnedItems };
  };

  activePickupsByDate.forEach((dayPickups, dayKey) => {
    // 1) Detect Paired Two-Way Swaps between two warehouses on the same day
    for (let i = 0; i < dayPickups.length; i++) {
      const a = dayPickups[i];
      if (swappedPickupIdsConsumed.has(a.pickupId)) continue;
      const whAKey = normalizeWarehouseAddrKey(a.addressLine, a.contactName || a.contactNumber);
      const homeA = whAKey ? warehouseHomeBrandByKey.get(whAKey) : undefined;
      if (!homeA) continue;

      const sampleABf = getBrandFamilyMeta(a.sampleTrackingBrand);
      const recABf = getBrandFamilyMeta(a.brandName);

      for (let j = i + 1; j < dayPickups.length; j++) {
        const b = dayPickups[j];
        if (swappedPickupIdsConsumed.has(b.pickupId)) continue;
        const whBKey = normalizeWarehouseAddrKey(b.addressLine, b.contactName || b.contactNumber);
        const homeB = whBKey ? warehouseHomeBrandByKey.get(whBKey) : undefined;
        if (!homeB || whAKey === whBKey || homeA.familyKey === homeB.familyKey) continue;

        const sampleBBf = getBrandFamilyMeta(b.sampleTrackingBrand);
        const recBBf = getBrandFamilyMeta(b.brandName);

        const aSampleBelongsToB = Boolean(sampleABf.key && homeB.residentBrandKeys.has(sampleABf.key));
        const bSampleBelongsToA = Boolean(sampleBBf.key && homeA.residentBrandKeys.has(sampleBBf.key));
        const inverseCountSwap =
          typeof a.confirmedCount === 'number' &&
          typeof b.confirmedCount === 'number' &&
          a.pickedUpCount > 0 &&
          b.pickedUpCount > 0 &&
          a.pickedUpCount !== b.pickedUpCount &&
          a.pickedUpCount === b.confirmedCount &&
          b.pickedUpCount === a.confirmedCount;
        const bMislabeledAsA = Boolean(recBBf.key && homeA.residentBrandKeys.has(recBBf.key) && bSampleBelongsToA);
        const aMislabeledAsB = Boolean(recABf.key && homeB.residentBrandKeys.has(recABf.key) && aSampleBelongsToB);

        const isTwoWaySwap =
          (aSampleBelongsToB && bSampleBelongsToA) ||
          (inverseCountSwap && (aSampleBelongsToB || bSampleBelongsToA || bMislabeledAsA || aMislabeledAsB)) ||
          (bMislabeledAsA && (aSampleBelongsToB || inverseCountSwap)) ||
          (aMislabeledAsB && (bSampleBelongsToA || inverseCountSwap));

        if (!isTwoWaySwap) continue;

        swappedPickupIdsConsumed.add(a.pickupId);
        swappedPickupIdsConsumed.add(b.pickupId);
        const swapId = `xswap_${dayKey}_${a.pickupId}_${b.pickupId}`;

        // Shipments pulled under Pickup A belong to B's warehouse brands (so their return goes to A's warehouse wrongly!)
        const resA = buildReturnedItemsForPickupOrBrand({
          pickupId: a.pickupId,
          dayKey,
          foreignBrandKeys: homeB.residentBrandKeys,
          routedWarehouseAddress: homeA.addressDisplay,
          routedWarehouseContact: homeA.contactDisplay,
          fallbackExpectedAddress: homeB.addressDisplay,
          fallbackExpectedContact: homeB.contactDisplay
        });
        // Shipments pulled under Pickup B belong to A's warehouse brands (so their return goes to B's warehouse wrongly!)
        const resB = buildReturnedItemsForPickupOrBrand({
          pickupId: b.pickupId,
          dayKey,
          foreignBrandKeys: homeA.residentBrandKeys,
          routedWarehouseAddress: homeB.addressDisplay,
          routedWarehouseContact: homeB.contactDisplay,
          fallbackExpectedAddress: homeA.addressDisplay,
          fallbackExpectedContact: homeA.contactDisplay
        });

        const combinedReturns = [...resA.returnedItems, ...resB.returnedItems];
        const actualBrandAtA = a.sampleTrackingBrand || homeB.familyLabel;
        const actualBrandAtB = b.sampleTrackingBrand || homeA.familyLabel;
        const swapSummaryA = `🚨 تبديل متبادل مع بيك أب #${b.pickupId} (${dayKey}): المندوب سحب ${a.pickedUpCount} شحنة تخص "${actualBrandAtA}" من مخزن "${homeA.familyLabel}" (المؤكد ${a.confirmedCount ?? '-'}) — العينة #${a.sampleTrackingNumber || '-'} · أي مرتجع من الـ ${a.pickedUpCount} شحنة هيرجع لمخزن "${homeA.contactDisplay || homeA.addressDisplay}" بالغلط!`;
        const swapSummaryB = `🚨 تبديل متبادل مع بيك أب #${a.pickupId} (${dayKey}): المندوب سحب ${b.pickedUpCount} شحنة تخص "${actualBrandAtB}" تحت اسم "${b.brandName || homeA.familyLabel}" من مخزن "${homeB.familyLabel}" (المؤكد ${b.confirmedCount ?? '-'}) — العينة #${b.sampleTrackingNumber || '-'} · أي مرتجع من الـ ${b.pickedUpCount} شحنة هيرجع لمخزن "${homeB.contactDisplay || homeB.addressDisplay}" بالغلط!`;

        a.isCrossBrandSwapped = true;
        a.crossBrandSwapId = swapId;
        a.crossBrandSwapSummary = swapSummaryA;
        a.reasonSummary = `${swapSummaryA}${a.reasonSummary ? ` | ${a.reasonSummary}` : ''}`;

        b.isCrossBrandSwapped = true;
        b.crossBrandSwapId = swapId;
        b.crossBrandSwapSummary = swapSummaryB;
        b.reasonSummary = `${swapSummaryB}${b.reasonSummary ? ` | ${b.reasonSummary}` : ''}`;

        allCrossBrandSwaps.push({
          id: swapId,
          date: dayKey,
          kind: 'paired_two_way_swap',
          pickupId: a.pickupId,
          recordedBrandName: a.brandName || homeA.familyLabel,
          warehouseAddress: homeA.addressDisplay,
          warehouseContact: homeA.contactDisplay,
          warehouseHomeBrand: homeA.familyLabel,
          actualShipmentsBrand: actualBrandAtA,
          pickedUpCount: a.pickedUpCount,
          confirmedCount: a.confirmedCount,
          sampleTrackingNumber: a.sampleTrackingNumber,
          sampleTrackingBrand: a.sampleTrackingBrand,
          partnerPickupId: b.pickupId,
          partnerWarehouseAddress: homeB.addressDisplay,
          partnerWarehouseContact: homeB.contactDisplay,
          partnerWarehouseHomeBrand: homeB.familyLabel,
          partnerActualShipmentsBrand: actualBrandAtB,
          partnerPickedUpCount: b.pickedUpCount,
          partnerConfirmedCount: b.confirmedCount,
          partnerSampleTrackingNumber: b.sampleTrackingNumber,
          affectedTotalShipmentsCount: resA.totalCount + resB.totalCount || a.pickedUpCount + b.pickedUpCount,
          affectedReturnsCount: combinedReturns.length,
          affectedReturnedShipments: combinedReturns,
          reasonSummary: `تبديل متبادل يوم ${dayKey} بين #${a.pickupId} (مخزن ${homeA.familyLabel} — سُحب منه ${a.pickedUpCount} لـ ${actualBrandAtA} مقابل تأكيد ${a.confirmedCount ?? '-'}) ↔ #${b.pickupId} (مخزن ${homeB.familyLabel} — سُحب منه ${b.pickedUpCount} لـ ${actualBrandAtB} مقابل تأكيد ${b.confirmedCount ?? '-'}). إجمالي المرتجعات المعرّضة للرجوع للعنوان العكسي: ${combinedReturns.length} بوليصة.`
        });
        break;
      }
    }

    // 2) Detect Single-Side Misrouted Pickups (only when the actual picked-up parcels in Deliveries belong to a brand whose home warehouse is a DIFFERENT warehouse!)
    dayPickups.forEach(p => {
      if (swappedPickupIdsConsumed.has(p.pickupId)) return;
      const whKey = normalizeWarehouseAddrKey(p.addressLine, p.contactName || p.contactNumber);
      const whHome = whKey ? warehouseHomeBrandByKey.get(whKey) : undefined;
      const whStat = whKey ? warehouseStatsMap.get(whKey) : undefined;
      if (!whHome) return;

      const recBf = getBrandFamilyMeta(p.brandName);
      const sampleBf = getBrandFamilyMeta(p.sampleTrackingBrand);
      const batchBrands = pickupBatchBrandCountsById.get(p.pickupId);

      // Check if any brand in the picked-up batch (or sample TN) actually belongs to a DIFFERENT home warehouse
      const foreignBrandKeys = new Set<string>();
      const foreignBrandLabels: string[] = [];
      if (batchBrands && batchBrands.size > 0) {
        batchBrands.forEach((bInfo, bKey) => {
          const bHome = homeWarehouseByBrandFamily.get(bKey);
          if (bHome && bHome.warehouseKey !== whKey && !whHome.residentBrandKeys.has(bKey)) {
            foreignBrandKeys.add(bKey);
            if (!foreignBrandLabels.includes(bInfo.label)) foreignBrandLabels.push(bInfo.label);
          }
        });
      } else if (sampleBf.key && !whHome.residentBrandKeys.has(sampleBf.key)) {
        const bHome = homeWarehouseByBrandFamily.get(sampleBf.key);
        if (!bHome || bHome.warehouseKey !== whKey) {
          foreignBrandKeys.add(sampleBf.key);
          foreignBrandLabels.push(sampleBf.label);
        }
      }

      if (foreignBrandKeys.size === 0) return;

      const primaryForeignKey = Array.from(foreignBrandKeys)[0] || sampleBf.key || recBf.key;
      const primaryForeignLabel =
        foreignBrandLabels.join(' + ') || p.sampleTrackingBrand || sampleBf.label || recBf.label;
      const expectedHome = primaryForeignKey ? homeWarehouseByBrandFamily.get(primaryForeignKey) : undefined;

      const returnedStats = buildReturnedItemsForPickupOrBrand({
        pickupId: p.pickupId,
        dayKey,
        foreignBrandKeys,
        routedWarehouseAddress: whHome.addressDisplay,
        routedWarehouseContact: whHome.contactDisplay,
        fallbackExpectedAddress: expectedHome?.addressDisplay || `مخزن ${primaryForeignLabel}`,
        fallbackExpectedContact: expectedHome?.contactDisplay
      });

      const swapId = `xsingle_${dayKey}_${p.pickupId}`;
      const summary = `⚠️ تداخل براند ومخزن في بيك أب #${p.pickupId} (${dayKey}): تم السحب من مخزن "${whHome.familyLabel}" (${whHome.addressDisplay}) لكن الشحنات المسحوبة تخص براند "${primaryForeignLabel}" ومخزنها الأصلي (${expectedHome?.addressDisplay || '-'})`;

      swappedPickupIdsConsumed.add(p.pickupId);
      p.isCrossBrandSwapped = true;
      p.crossBrandSwapId = swapId;
      p.crossBrandSwapSummary = summary;
      p.reasonSummary = `${summary}${p.reasonSummary ? ` | ${p.reasonSummary}` : ''}`;

      allCrossBrandSwaps.push({
        id: swapId,
        date: dayKey,
        kind: 'single_misrouted_pickup',
        pickupId: p.pickupId,
        recordedBrandName: p.brandName || '-',
        warehouseAddress: whHome.addressDisplay,
        warehouseContact: whHome.contactDisplay,
        warehouseHomeBrand: whHome.familyLabel,
        actualShipmentsBrand: primaryForeignLabel,
        pickedUpCount: p.pickedUpCount,
        confirmedCount: p.confirmedCount,
        sampleTrackingNumber: p.sampleTrackingNumber,
        sampleTrackingBrand: p.sampleTrackingBrand,
        affectedTotalShipmentsCount: Math.max(p.pickedUpCount, returnedStats.totalCount),
        affectedReturnsCount: returnedStats.returnedItems.length,
        affectedReturnedShipments: returnedStats.returnedItems,
        reasonSummary: summary
      });
    });
  });

  allCrossBrandSwaps.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'paired_two_way_swap' ? -1 : 1;
    return b.date.localeCompare(a.date);
  });

  // Attach wrongReturnWarehouseNote to matching sheetRows built earlier
  sheetRows.forEach(r => {
    const note = wrongReturnWarehouseNoteByTracking.get(r.trackingKey);
    if (note) {
      r.wrongReturnWarehouseNote = note;
      r.warehouseReturnNote = r.warehouseReturnNote
        ? `${note} · (${r.warehouseReturnNote})`
        : note;
    }
  });

  const brandDisplayByKey = new Map<string, string>();
  sheetRows.forEach(r => {
    if (!r.brandName) return;
    const k = normalizeBrandKey(r.brandName);
    const existing = brandDisplayByKey.get(k);
    // Prefer spelling with Hamza (e.g., "إن تولز للعدد") if available
    if (!existing || (/[أإآ]/.test(r.brandName) && !/[أإآ]/.test(existing))) {
      brandDisplayByKey.set(k, r.brandName);
    }
  });
  rawCompensations.forEach(c => {
    if (!c.brandName) return;
    const k = normalizeBrandKey(c.brandName);
    if (!brandDisplayByKey.has(k)) {
      brandDisplayByKey.set(k, c.brandName);
    }
  });
  rawPickupRequests.forEach(p => {
    if (!p.brandName) return;
    const k = normalizeBrandKey(p.brandName);
    if (!brandDisplayByKey.has(k)) {
      brandDisplayByKey.set(k, p.brandName);
    }
  });
  const availableSheetBrands = Array.from(brandDisplayByKey.values()).sort((a, b) =>
    a.localeCompare(b, 'ar')
  );

  const normalizedBrandFilter = sheetBrandFilter !== 'all' ? normalizeBrandKey(sheetBrandFilter) : 'all';
  const filterBrandFamily =
    sheetBrandFilter !== 'all' ? getBrandFamilyMeta(sheetBrandFilter) : { key: '', label: '' };

  const filteredCrossBrandSwaps =
    normalizedBrandFilter === 'all'
      ? allCrossBrandSwaps
      : allCrossBrandSwaps.filter(s => {
          const candidates = [
            s.recordedBrandName,
            s.warehouseHomeBrand,
            s.actualShipmentsBrand,
            s.sampleTrackingBrand,
            s.partnerWarehouseHomeBrand,
            s.partnerActualShipmentsBrand
          ];
          return candidates.some(
            c =>
              Boolean(c) &&
              (normalizeBrandKey(c) === normalizedBrandFilter ||
                (filterBrandFamily.key && getBrandFamilyMeta(c).key === filterBrandFamily.key))
          );
        });
  const visibleSwapIds = new Set(filteredCrossBrandSwaps.map(s => s.id));

  const filteredSheetRows = sheetRows.filter(r => {
    if (matchWithStoreOrders && carrierFilter !== 'all') {
      if (r.matchedOrder && (r.matchedOrder.shippingCompany || 'غير محدد') !== carrierFilter) {
        return false;
      }
    }
    if (normalizedBrandFilter !== 'all') {
      if (normalizeBrandKey(r.brandName) !== normalizedBrandFilter) return false;
    }
    return true;
  });

  const filteredCompensations = rawCompensations.filter(c => {
    if (normalizedBrandFilter !== 'all') {
      if (normalizeBrandKey(c.brandName) !== normalizedBrandFilter) return false;
    }
    return true;
  });

  const filteredPickups = rawPickupRequests
    .filter(p => {
      if (normalizedBrandFilter !== 'all') {
        const directMatch = normalizeBrandKey(p.brandName) === normalizedBrandFilter;
        const swapMatch = Boolean(p.crossBrandSwapId && visibleSwapIds.has(p.crossBrandSwapId));
        if (!directMatch && !swapMatch) return false;
      }
      return true;
    })
    .sort((a, b) => (b.scheduledDate || b.creationDate).localeCompare(a.scheduledDate || a.creationDate));

  // Build Unified Inventory (settings.products) matcher for Price Anomaly (#5) & Under-Compensations (#1)
  const normalizeArabicTokens = (rawText: string): string => {
    return toWesternDigits(rawText || '')
      .toLowerCase()
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[-_/\\.,+|()[\]{}]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  interface CatalogPriceEntry {
    id: string;
    name: string;
    sku: string;
    normName: string;
    tokens: string[];
    price: number;
  }
  const catalogEntries: CatalogPriceEntry[] = [];
  (Array.isArray(settings?.products) ? settings.products : []).forEach(prod => {
    const basePrice = Number(prod.price) || 0;
    const normName = normalizeArabicTokens(prod.name || '');
    if (normName && basePrice > 0) {
      const tokens = normName.split(' ').filter(t => t.length >= 2);
      catalogEntries.push({
        id: prod.id,
        name: prod.name,
        sku: String(prod.sku || '').trim().toLowerCase(),
        normName,
        tokens,
        price: basePrice
      });
    }
    if (prod.hasVariants && Array.isArray(prod.variants)) {
      prod.variants.forEach(v => {
        const vPrice = Number(v.price) || 0;
        const optSuffix = v.options ? Object.values(v.options).join(' ') : '';
        const combined = normalizeArabicTokens(`${prod.name || ''} ${optSuffix}`);
        if (combined && vPrice > 0 && combined !== normName) {
          catalogEntries.push({
            id: `${prod.id}_${v.id}`,
            name: optSuffix ? `${prod.name} (${optSuffix})` : prod.name,
            sku: String(v.sku || prod.sku || '').trim().toLowerCase(),
            normName: combined,
            tokens: combined.split(' ').filter(t => t.length >= 2),
            price: vPrice
          });
        }
      });
    }
  });

  const matchSingleSegmentToCatalog = (segmentRaw: string): { entry: CatalogPriceEntry; score: number } | null => {
    const cleaned = normalizeArabicTokens(segmentRaw.replace(/\b[x×*]\s*\d+\b/gi, ' '));
    if (!cleaned || catalogEntries.length === 0) return null;
    const segTokens = cleaned.split(' ').filter(t => t.length >= 2);
    let best: { entry: CatalogPriceEntry; score: number } | null = null;
    for (const entry of catalogEntries) {
      if (entry.sku && entry.sku.length >= 3 && cleaned.includes(entry.sku)) {
        return { entry, score: 1.0 };
      }
      if (cleaned === entry.normName) {
        return { entry, score: 1.0 };
      }
      if (cleaned.includes(entry.normName) || (entry.normName.length >= 5 && entry.normName.includes(cleaned))) {
        const sc = 0.92;
        if (!best || sc > best.score) best = { entry, score: sc };
        continue;
      }
      if (entry.tokens.length === 0 || segTokens.length === 0) continue;
      let hit = 0;
      for (const tok of entry.tokens) {
        if (segTokens.includes(tok)) hit += 1;
      }
      const recall = hit / entry.tokens.length;
      const precision = hit / segTokens.length;
      const f1 = recall + precision > 0 ? (2 * recall * precision) / (recall + precision) : 0;
      if (hit >= 2 && f1 >= 0.6) {
        if (!best || f1 > best.score) best = { entry, score: f1 };
      }
    }
    return best;
  };

  const matchUnifiedInventoryProduct = (
    pkgDesc?: string
  ): { productName: string; expectedBundlePrice: number; matchScore: number } | null => {
    if (!pkgDesc || pkgDesc === 'N/A' || catalogEntries.length === 0) return null;
    // Split multi-item Bosta descriptions like "Product A X 1 Product B X 2"
    const segRegex = /(.+?)\s*[x×*]\s*(\d+)/gi;
    const segs: Array<{ text: string; qty: number }> = [];
    let m: RegExpExecArray | null;
    while ((m = segRegex.exec(pkgDesc)) !== null) {
      const txt = m[1].trim();
      const qty = Math.max(1, Number(m[2]) || 1);
      if (txt) segs.push({ text: txt, qty });
    }
    if (segs.length >= 2) {
      let sumPrice = 0;
      let allMatched = true;
      const names: string[] = [];
      let minScore = 1;
      for (const s of segs) {
        const hit = matchSingleSegmentToCatalog(s.text);
        if (!hit) {
          allMatched = false;
          break;
        }
        sumPrice += hit.entry.price * s.qty;
        names.push(s.qty > 1 ? `${hit.entry.name} ×${s.qty}` : hit.entry.name);
        minScore = Math.min(minScore, hit.score);
      }
      if (allMatched && sumPrice > 0) {
        return {
          productName: names.join(' + '),
          expectedBundlePrice: Math.round(sumPrice * 100) / 100,
          matchScore: minScore
        };
      }
    }
    const singleQtyMatch = pkgDesc.match(/[x×*]\s*(\d+)\s*$/i);
    const qty = singleQtyMatch ? Math.max(1, Number(singleQtyMatch[1]) || 1) : 1;
    const single = matchSingleSegmentToCatalog(pkgDesc);
    if (!single) return null;
    return {
      productName: qty > 1 ? `${single.entry.name} ×${qty}` : single.entry.name,
      expectedBundlePrice: Math.round(single.entry.price * qty * 100) / 100,
      matchScore: single.score
    };
  };

  // Build product median COD baseline from Deliveries Export & Cash Cycles to catch Under-Compensated Shipments & Product Price Drops
  const normalizeProdDescKey = (desc: string): string =>
    desc.trim().toLowerCase().replace(/\s+/g, ' ');
  const productCodSamples = new Map<string, number[]>();
  const addProductCodSample = (desc?: string, codVal?: number) => {
    if (!desc || desc === 'N/A' || !codVal || codVal <= 0) return;
    const k = normalizeProdDescKey(desc);
    const list = productCodSamples.get(k) || [];
    list.push(codVal);
    productCodSamples.set(k, list);
  };
  sheetRows.forEach(r => {
    if (r.category !== 'duplicate' && r.sheetGrossAmount > 0 && !r.sheetStatus.toLowerCase().includes('deleted')) {
      addProductCodSample(r.packageDescription, r.sheetGrossAmount);
    }
  });
  bostaOpMetaByKey.forEach(op => {
    if (op.codAmount > 0 && !op.deliveryState.toLowerCase().includes('deleted')) {
      addProductCodSample(op.packageDescription, op.codAmount);
    }
  });
  const productMedianCodMap = new Map<
    string,
    { medianCod: number; sampleCount: number; minCod: number; maxCod: number }
  >();
  productCodSamples.forEach((vals, key) => {
    const sorted = [...vals].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const medianCod =
      sorted.length % 2 === 1 ? sorted[mid] : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 100) / 100;
    productMedianCodMap.set(key, {
      medianCod,
      sampleCount: sorted.length,
      minCod: sorted[0],
      maxCod: sorted[sorted.length - 1]
    });
  });

  const activeRateMatrix: BostaRateMatrix = zoneRates.rateMatrix || DEFAULT_BOSTA_RATE_MATRIX;

  const resolveBostaZoneId = (cityRaw: string): BostaZoneId | null => {
    const c = cityRaw.trim().toLowerCase();
    if (!c) return null;
    if (
      c.includes('sinai') ||
      c.includes('سيناء') ||
      c.includes('sharm') ||
      c.includes('شرم') ||
      c.includes('arish') ||
      c.includes('عريش') ||
      c.includes('new valley') ||
      c.includes('الوادي الجديد') ||
      c.includes('وادي الجديد')
    ) {
      return 'sinai_new_valley';
    }
    if (
      c.includes('north coast') ||
      c.includes('الساحل') ||
      c.includes('ساحل شمالي') ||
      c.includes('alamein') ||
      c.includes('العلمين')
    ) {
      return 'north_coast';
    }
    if (
      c.includes('qena') ||
      c.includes('قنا') ||
      c.includes('luxor') ||
      c.includes('أقصر') ||
      c.includes('اقصر') ||
      c.includes('aswan') ||
      c.includes('أسوان') ||
      c.includes('اسوان') ||
      c.includes('red sea') ||
      c.includes('البحر الأحمر') ||
      c.includes('بحر احمر') ||
      c.includes('hurghada') ||
      c.includes('غردقة') ||
      c.includes('matrouh') ||
      c.includes('مطروح')
    ) {
      return 'south_upper';
    }
    if (
      c.includes('fayoum') ||
      c.includes('فيوم') ||
      c.includes('beni suef') ||
      c.includes('bani suif') ||
      c.includes('بني سويف') ||
      c.includes('minya') ||
      c.includes('menya') ||
      c.includes('منيا') ||
      c.includes('assiut') ||
      c.includes('assuit') ||
      c.includes('asyut') ||
      c.includes('أسيوط') ||
      c.includes('اسيوط') ||
      c.includes('sohag') ||
      c.includes('سوهاج')
    ) {
      return 'north_upper';
    }
    if (
      c.includes('alex') ||
      c.includes('إسكندرية') ||
      c.includes('اسكندرية') ||
      c.includes('اسكندريه') ||
      c.includes('behira') ||
      c.includes('beheira') ||
      c.includes('بحيرة') ||
      c.includes('بحيره')
    ) {
      return 'alex_beheira';
    }
    if (
      c.includes('cairo') ||
      c.includes('giza') ||
      c.includes('قاهرة') ||
      c.includes('القاهرة') ||
      c.includes('جيزة') ||
      c.includes('الجيزة') ||
      c.includes('6th') ||
      c.includes('october') ||
      c.includes('أكتوبر') ||
      c.includes('helwan') ||
      c.includes('حلوان') ||
      c.includes('maadi') ||
      c.includes('nasr') ||
      c.includes('tagamo') ||
      c.includes('shobra') ||
      c.includes('شبرا')
    ) {
      return 'cairo_giza';
    }
    if (
      c.includes('dakahlia') ||
      c.includes('دقهلية') ||
      c.includes('منصورة') ||
      c.includes('kalioubia') ||
      c.includes('qalyubia') ||
      c.includes('قليوبية') ||
      c.includes('gharbia') ||
      c.includes('غربية') ||
      c.includes('kafr') ||
      c.includes('كفر الشيخ') ||
      c.includes('menoufia') ||
      c.includes('monufia') ||
      c.includes('منوفية') ||
      c.includes('sharqia') ||
      c.includes('sharkia') ||
      c.includes('شرقية') ||
      c.includes('damietta') ||
      c.includes('دمياط') ||
      c.includes('ismailia') ||
      c.includes('إسماعيلية') ||
      c.includes('اسماعيلية') ||
      c.includes('port said') ||
      c.includes('بورسعيد') ||
      c.includes('suez') ||
      c.includes('سويس')
    ) {
      return 'delta_canal';
    }
    return 'delta_canal';
  };

  const resolveBostaPackageSizeId = (sizeRaw: string): BostaPackageSizeId => {
    const s = sizeRaw.trim().toLowerCase();
    if (!s || s === 'normal' || s === 'small' || s === 'medium' || s.includes('صغير') || s.includes('متوسط')) {
      return 'normal';
    }
    if (s.includes('heavy') || s.includes('ضخم')) return 'heavy_bulky';
    if (s.includes('light bulky') || s.includes('bulky') || s.includes('شحنة كبيرة')) return 'light_bulky';
    if (s.includes('xxl') || s.includes('white bag') || s.includes('كيس أبيض')) return 'xxl';
    if (s.includes('x-large') || s.includes('xlarge') || s === 'xl' || s.includes('أكبر')) return 'xlarge';
    if (s.includes('large') || s === 'l' || s.includes('كبير')) return 'large';
    return 'normal';
  };

  // Evaluate Compensations automatically against Deliveries_Export return proof + Bosta tariff math!
  filteredCompensations.forEach(c => {
    const storeVal = c.matchedOrder ? Number(c.matchedOrder.totalPrice) || 0 : 0;
    const prodStats = c.packageDescription
      ? productMedianCodMap.get(normalizeProdDescKey(c.packageDescription))
      : undefined;
    const invMatch = matchUnifiedInventoryProduct(c.packageDescription);
    const opMeta = c.orderId && c.orderId !== '-' ? bostaOpMetaByKey.get(c.orderId) : undefined;
    const ccMeta = c.orderId && c.orderId !== '-' ? cashCyclesByKey.get(c.orderId) : undefined;

    const preVat = c.preVatEquivalent ?? Math.round((c.compensationAmount / 1.14) * 100) / 100;
    const zoneId = resolveBostaZoneId(c.dropoffCity);
    const sizeId = resolveBostaPackageSizeId(c.packageSize);
    const zoneRatesObj = zoneId ? activeRateMatrix[zoneId]?.[sizeId] : undefined;
    const expectedRtoBase = zoneRatesObj?.rto;
    const expectedSendBase = zoneRatesObj?.send;
    const zoneLabelAr = zoneId ? BOSTA_ZONE_META.find(z => z.id === zoneId)?.labelAr : undefined;

    // Auto-deduce WHY this compensation amount matches shipping + fees + VAT
    if (ccMeta && ccMeta.fees > 0 && Math.abs(c.compensationAmount - ccMeta.fees) <= 1.2) {
      c.shippingRefundBreakdownAr = `استرداد مطابق لإجمالي رسوم الشحنة في Cash Cycles (${ccMeta.fees.toLocaleString()} ج.م شاملة الضريبة)`;
    } else if (
      expectedRtoBase &&
      preVat >= expectedRtoBase - 2 &&
      preVat <= (expectedSendBase || expectedRtoBase) + 45
    ) {
      const extraFees = Math.round((preVat - expectedRtoBase) * 100) / 100;
      const cycleDates =
        opMeta?.pickedUpDate && opMeta?.deliveredAt
          ? ` · مسار الإرجاع: ${opMeta.pickedUpDate} → ${opMeta.deliveredAt}`
          : '';
      const flexTag = opMeta?.hasFlexShip ? ' · (طلب FlexShip)' : '';
      c.shippingRefundBreakdownAr = `استرداد مصاريف شحن المرتجع (${zoneLabelAr || c.dropoffCity || '-'}): ${preVat} ج.م قبل الضريبة = ${expectedRtoBase} شحن RTO${
        extraFees > 0.5 ? ` + ${extraFees} تأمين/فتح شحنة` : ''
      } (+14% ض = ${c.compensationAmount.toLocaleString()} ج.م)${flexTag}${cycleDates}`;
    } else if (opMeta?.exceptionReason) {
      c.shippingRefundBreakdownAr = `تعويض بـ ${preVat} ج.م قبل الضريبة (+14% ض = ${c.compensationAmount.toLocaleString()} ج.م) — ${opMeta.exceptionReason}`;
    }

    const expectedVal = Math.max(
      storeVal,
      opMeta?.codAmount || 0,
      prodStats?.medianCod || 0,
      invMatch?.expectedBundlePrice || 0
    );

    const stLow = (c.orderStatus || '').trim().toLowerCase();
    const isLostOrTerminatedStatus =
      stLow === '60' ||
      stLow === '48' ||
      stLow === '47' ||
      stLow.includes('lost') ||
      stLow.includes('damag') ||
      stLow.includes('terminat');
    const isRtoStatus46 =
      !isLostOrTerminatedStatus &&
      (stLow === '46' || stLow.includes('rto') || stLow.includes('return') || c.orderType.toUpperCase() === 'RTO');

    const opDelLow = (opMeta?.deliveryState || '').toLowerCase();
    const opReturnedToOriginConfirmed = Boolean(
      opMeta &&
        (opDelLow.includes('returned to origin') || opDelLow.includes('returned to business')) &&
        (opMeta.returnAttemptsCount > 0 || Boolean(opMeta.deliveredAt))
    );

    if (opMeta) {
      c.deliveriesReturnConfirmed = opReturnedToOriginConfirmed;
      c.deliveriesState = opMeta.deliveryState;
      c.deliveriesReturnedAt = opMeta.deliveredAt || opMeta.updatedAt || undefined;
      c.deliveriesReturnAttempts = opMeta.returnAttemptsCount;
      c.deliveriesCurrentHub = opMeta.currentHub || undefined;
    }

    if (expectedVal > 0) {
      c.expectedProductValue = expectedVal;
    }

    const looksLikeShippingRefundOnly =
      c.compensationAmount > 0 &&
      ((expectedVal >= 200 && c.compensationAmount < expectedVal * 0.45) ||
        (expectedVal < 200 && Boolean(c.shippingRefundBreakdownAr) && c.compensationAmount <= 260));

    if (looksLikeShippingRefundOnly) {
      const shortfall = expectedVal >= 200 ? Math.round((expectedVal - c.compensationAmount) * 100) / 100 : 0;

      if (opReturnedToOriginConfirmed && !isLostOrTerminatedStatus) {
        // PROVEN IN DELIVERIES_EXPORT: Product returned to merchant's warehouse + Bosta refunded RTO shipping fees!
        c.compAuditVerdict = 'returned_to_warehouse_shipping_refund';
        c.isUnderCompensated = false;
        c.shortfallAmount = 0;
        const retDate = c.deliveriesReturnedAt || c.confirmedAt || c.completedAt || '-';
        c.underCompReasonAr = `تأكد أوتوماتيكياً من Deliveries Export: المنتج رجع لمخزنك (${opMeta!.deliveryState} بتاريخ ${retDate} · ${Math.max(1, opMeta!.returnAttemptsCount)} محاولة إرجاع${opMeta!.currentHub ? ` — ${opMeta!.currentHub}` : ''})، والتعويض (+${c.compensationAmount.toLocaleString()} ج.م) هو استرداد مصاريف الشحن فقط — حسابك سليم ✅`;
      } else if (!opMeta && isRtoStatus46 && Boolean(c.confirmedAt || c.completedAt)) {
        // Older than uploaded Deliveries_Export window, but Compensations itself marks Status = 46 (RTO) & amount = shipping refund!
        c.compAuditVerdict = 'rto_status_shipping_refund_outside_deliveries';
        c.isUnderCompensated = false;
        c.shortfallAmount = shortfall;
        const valueNote = expectedVal >= 200 ? ` (قيمتها ${expectedVal.toLocaleString()} ج.م)` : '';
        c.underCompReasonAr = `مسجل بشيت التعويضات كـ مرتجع للراسل RTO (46) بتاريخ اكتمال (${c.completedAt || c.confirmedAt}) وتعويض يطابق مصاريف الشحن فقط (+${c.compensationAmount.toLocaleString()} ج.م) — لكن البوليصة أقدم من شيت Deliveries المرفوع؛ ارفع Deliveries أقدم أو تأكد من دخول "${c.packageDescription || 'المنتج'}" المخزن${valueNote}.`;
      } else if (expectedVal >= 200) {
        // TRUE UNDER-COMPENSATION: Status 60 (Lost/Damaged), Terminated, or Deliveries shows NOT returned to warehouse!
        c.compAuditVerdict = 'true_under_compensated';
        c.isUnderCompensated = true;
        c.shortfallAmount = shortfall;
        const sourceTxt =
          invMatch && invMatch.expectedBundlePrice >= expectedVal
            ? `المخزون الموحد (${invMatch.productName})`
            : 'متوسط/سعر الشيت';
        const opProofGap = opMeta
          ? ` وحالة Deliveries: (${opMeta.deliveryState}${opMeta.currentHub ? ` في ${opMeta.currentHub}` : ''} · محاولات الإرجاع: ${opMeta.returnAttemptsCount}) — لم يرجع لمخزنك!`
          : ` وكود الحالة بالشيت (${c.orderStatusLabel}) يثبت عدم تمام الإرجاع!`;
        c.underCompReasonAr = `تعويض جزئي/رسوم شحن فقط (+${c.compensationAmount.toLocaleString()} ج.م ≈ ${preVat} ج.م قبل الضريبة) بينما قيمة "${
          c.packageDescription || 'المنتج'
        }" حسب ${sourceTxt} = ${expectedVal.toLocaleString()} ج.م.${opProofGap} طالب بباقي القيمة (${shortfall.toLocaleString()} ج.م)!`;
      } else {
        c.compAuditVerdict = 'valid_or_full_compensation';
      }
    } else {
      c.compAuditVerdict = 'valid_or_full_compensation';
    }
  });

  // Audit Cash Wallet Compensations & Positive Adjustments inside Transactions (Dual-Wallet Coverage)
  const walletCompensations: WalletCompensationAuditEntry[] = [];
  const matchedCompRowIds = new Set<string>();
  ledgerRows.forEach(tx => {
    const catLow = tx.category.toLowerCase();
    const isWalletComp = catLow.includes('compensation');
    const isPackingRefund =
      catLow.includes('packaging material refund') || catLow.includes('packing material refund');
    const isPosAdj = catLow.includes('balance adjustment') && tx.amount > 0;
    if (!isWalletComp && !isPackingRefund && !isPosAdj) return;

    const preVat = Math.round((Math.abs(tx.amount) / 1.14) * 100) / 100;
    const compMatch = isWalletComp
      ? rawCompensations.find(
          c =>
            !matchedCompRowIds.has(c.id) &&
            Math.abs(c.compensationAmount - tx.amount) <= 0.5 &&
            (!tx.cashoutId || !c.cashoutId || tx.cashoutId === c.cashoutId)
        )
      : undefined;
    if (compMatch) matchedCompRowIds.add(compMatch.id);

    const isSuspectedShippingOnlyRefund =
      isWalletComp &&
      tx.amount > 0 &&
      tx.amount <= 260 &&
      compMatch?.compAuditVerdict !== 'returned_to_warehouse_shipping_refund';

    let auditStatus: WalletCompensationAuditEntry['auditStatus'] = 'undocumented_in_comp_sheet';
    let inferredNoteAr = '';
    if (isPackingRefund) {
      auditStatus = 'packing_refund';
      inferredNoteAr = `استرداد تكلفة مستلزمات تغليف إلى المحفظة النقدية (+${tx.amount.toLocaleString()} ج.م)`;
    } else if (isPosAdj) {
      auditStatus = 'balance_adjustment';
      inferredNoteAr = `تسوية رصيد موجبة بالمحفظة (+${tx.amount.toLocaleString()} ج.م)`;
    } else if (compMatch) {
      auditStatus = 'documented_in_comp_sheet';
      if (compMatch.compAuditVerdict === 'returned_to_warehouse_shipping_refund') {
        inferredNoteAr = `موثق (بوليصة ${compMatch.orderId}) — رجع لمخزنك بتأكيد Deliveries (${compMatch.deliveriesReturnedAt || 'Returned to origin'}) + استرداد مصاريف الشحن ✅`;
      } else if (compMatch.compAuditVerdict === 'rto_status_shipping_refund_outside_deliveries') {
        inferredNoteAr = `موثق كـ RTO 46 (بوليصة ${compMatch.orderId}) — استرداد مصاريف شحن (خارج مدى Deliveries المرفوع، تأكد من وجود المنتج بالمخزن)`;
      } else if (compMatch.isUnderCompensated) {
        inferredNoteAr = `موثق في جدول التعويضات (بوليصة ${compMatch.orderId}) — تنبيه: تعويض رسوم شحن فقط لبضاعة لم ترجع للمخزن!`;
      } else {
        inferredNoteAr = `موثق ومطابق لبوليصة #${compMatch.orderId} في جدول Compensations (${compMatch.customerName || '-'})`;
      }
    } else {
      auditStatus = 'undocumented_in_comp_sheet';
      inferredNoteAr = isSuspectedShippingOnlyRefund
        ? `تعويض نزل بالمحفظة النقدية (${preVat} ج.م قبل 14% ض.ق.م) بدون صف مقابل في جدول Compensations المرفوع — راجع هل هو رد رسوم شحن أم تعويض مفقود منقوص`
        : `تعويض نزل بالمحفظة النقدية (${preVat} ج.م قبل الضريبة) ولم يظهر في جدول Compensations المرفوع`;
    }

    walletCompensations.push({
      id: `wcomp_${tx.transactionId}_${tx.rowIndex}`,
      transactionId: tx.transactionId,
      date: tx.date,
      category: tx.category,
      categoryAr: tx.categoryAr,
      amount: tx.amount,
      preVatEquivalent: preVat,
      cashoutId: tx.cashoutId,
      cashoutDate: tx.cashoutDate,
      matchedCompensationOrderId: compMatch?.orderId,
      matchedCompensationId: compMatch?.compensationId,
      matchedCustomerName: compMatch?.matchedOrder?.customerName || compMatch?.customerName,
      matchedProduct: compMatch?.packageDescription,
      auditStatus,
      isSuspectedShippingOnlyRefund,
      inferredNoteAr
    });
  });

  const undocumentedWalletComps = walletCompensations.filter(
    w => w.auditStatus === 'undocumented_in_comp_sheet'
  );
  transactionsSummary.walletCompensations = walletCompensations;
  transactionsSummary.undocumentedWalletCompCount = undocumentedWalletComps.length;
  transactionsSummary.undocumentedWalletCompAmount =
    Math.round(undocumentedWalletComps.reduce((s, w) => s + w.amount, 0) * 100) / 100;

  const underCompensatedRows = filteredCompensations.filter(c => c.isUnderCompensated);
  const returnedRtoShippingRefundCount = filteredCompensations.filter(
    c => c.compAuditVerdict === 'returned_to_warehouse_shipping_refund'
  ).length;
  const outsideDeliveriesRtoCount = filteredCompensations.filter(
    c => c.compAuditVerdict === 'rto_status_shipping_refund_outside_deliveries'
  ).length;
  const compensationsSummary: CompensationsAuditSummary = {
    hasCompensationsSheet: compensationFiles.length > 0,
    totalCompensatedAmount:
      Math.round(filteredCompensations.reduce((s, c) => s + c.compensationAmount, 0) * 100) / 100,
    paidOutCompensationAmount:
      Math.round(
        filteredCompensations
          .filter(c => c.isPaidOut)
          .reduce((s, c) => s + c.compensationAmount, 0) * 100
      ) / 100,
    pendingCompensationAmount:
      Math.round(
        filteredCompensations
          .filter(c => !c.isPaidOut)
          .reduce((s, c) => s + c.compensationAmount, 0) * 100
      ) / 100,
    underCompensatedCount: underCompensatedRows.length,
    underCompensatedShortfallAmount:
      Math.round(underCompensatedRows.reduce((s, c) => s + (c.shortfallAmount || 0), 0) * 100) / 100,
    returnedRtoShippingRefundCount,
    outsideDeliveriesRtoCount,
    entries: filteredCompensations
  };

  const wrongfulPickupFeeEntries = pickupFeeAudits.filter(a => a.verdict === 'wrongful_deduction');
  const wrongfulPickupFeeAmount =
    Math.round(wrongfulPickupFeeEntries.reduce((s, a) => s + a.overchargeAmount, 0) * 100) / 100;

  const crossBrandSwappedReturnsCount = Array.from(
    new Set(
      filteredCrossBrandSwaps.flatMap(s => s.affectedReturnedShipments.map(it => it.trackingKey))
    )
  ).length;

  const pickupRequestsSummary: PickupRequestsAuditSummary = {
    hasPickupSheet: pickupFiles.length > 0,
    businessTier: filteredPickups.find(p => p.businessTier)?.businessTier,
    totalPickups: filteredPickups.length,
    pickedUpRequestsCount: filteredPickups.filter(p => !p.status.toLowerCase().includes('cancel')).length,
    canceledRequestsCount: filteredPickups.filter(p => p.status.toLowerCase().includes('cancel')).length,
    totalPickedUpParcels: filteredPickups.reduce((s, p) => s + p.pickedUpCount, 0),
    totalReceivedParcels: filteredPickups.reduce((s, p) => s + (p.receivedCount ?? p.pickedUpCount), 0),
    varianceGapCount: filteredPickups.filter(
      p => p.alertFlag === 'variance_gap' || p.alertFlag === 'pending_hub_receipt'
    ).length,
    confirmedByBusinessMismatchCount: filteredPickups.filter(
      p => (p.variancePickedVsConfirmed || 0) > 0
    ).length,
    rescheduledOrDelayedCount: filteredPickups.filter(p => p.isRescheduledOrDelayed).length,
    smallPickupCount: filteredPickups.filter(p => p.isSmallPickupFeeRisk).length,
    wrongfulPickupFeeCount: wrongfulPickupFeeEntries.length,
    wrongfulPickupFeeAmount,
    crossBrandSwapCount: filteredCrossBrandSwaps.length,
    crossBrandSwappedReturnsCount,
    crossBrandSwaps: filteredCrossBrandSwaps,
    entries: filteredPickups
  };

  // Bosta Credits Sheet (Customer Care Vouchers, Packaging Material Payments, Shipping Fee Points Deductions, Credit Balance)
  const translateCreditCategory = (cat: string): string => {
    const low = cat.trim().toLowerCase();
    if (low.includes('customer care voucher') || low.includes('voucher')) {
      return 'قسيمة رصيد / تعويض دعم (Voucher)';
    }
    if (low.includes('packaging material payment') || low.includes('packing material payment')) {
      return 'سداد خامات تغليف من الرصيد';
    }
    if (low.includes('packaging material refund') || low.includes('packing material refund')) {
      return 'استرداد خامات تغليف للرصيد';
    }
    if (
      low.includes('shipping') ||
      low.includes('delivery') ||
      low.includes('order') ||
      low.includes('fee') ||
      low.includes('شحن') ||
      low.includes('بوليصة')
    ) {
      return 'خصم مصاريف شحن من رصيد النقاط';
    }
    if (low.includes('promo') || low.includes('bonus')) {
      return 'رصيد ترويجي / هدية';
    }
    if (low.includes('refund')) return 'استرداد للرصيد';
    return cat || 'حركة رصيد بوسطة';
  };

  const creditEntries: BostaCreditEntry[] = [];
  const seenCreditKeys = new Set<string>();
  let currentCreditsBalance: number | null = null;
  let totalAddedCredits = 0;
  let totalSpentCredits = 0;
  let voucherCreditsAmount = 0;
  let packagingPaymentsAmount = 0;

  creditsFiles.forEach(file => {
    file.rows.forEach(entry => {
      const raw = entry.raw;
      const txId = normalizeTrackingCode(
        pickCell(raw, undefined, ['transaction_id', 'transactions id', 'transaction id'])
      );
      const businessId = String(pickCell(raw, undefined, ['business_id', 'business id']) || '').trim();
      const trackingNumberFromSheet = normalizeTrackingCode(
        pickCell(raw, undefined, ['tracking_number', 'tracking number', 'order id'])
      );
      const manualTracking = txId ? normalizeTrackingCode(manualCreditTrackingMap[txId]) : '';
      const trackingNumber = trackingNumberFromSheet || manualTracking;
      const manualBoundTracking = Boolean(!trackingNumberFromSheet && manualTracking);
      const amt = parseNumericCell(pickCell(raw, undefined, ['amount', 'credit amount']));
      const balCell = pickCell(raw, undefined, ['balance']);
      const bal = balCell !== '' && balCell !== undefined ? parseNumericCell(balCell) : null;
      const dateStr = formatSheetDateCell(
        pickCell(raw, undefined, ['created_at', 'created at', 'date'])
      );
      const cat = String(pickCell(raw, undefined, ['category']) || '').trim();
      const subCat = String(pickCell(raw, undefined, ['sub_category', 'sub category']) || '').trim();

      if (!txId && !cat && amt === 0 && bal === null) return;
      const dedupeKey = txId ? `${txId}|${amt}|${dateStr}` : `${file.fileName}_${entry.rowIndex}`;
      if (seenCreditKeys.has(dedupeKey)) return;
      seenCreditKeys.add(dedupeKey);

      if (currentCreditsBalance === null && bal !== null) {
        currentCreditsBalance = bal;
      }
      if (amt > 0) totalAddedCredits += amt;
      else if (amt < 0) totalSpentCredits += Math.abs(amt);

      const catLow = cat.toLowerCase();
      const subCatLow = subCat.toLowerCase();
      const isPackagingSpend =
        catLow.includes('packaging') ||
        catLow.includes('packing') ||
        subCatLow.includes('packaging') ||
        subCatLow.includes('packing') ||
        catLow.includes('تغليف') ||
        subCatLow.includes('تغليف');
      if (catLow.includes('voucher')) {
        voucherCreditsAmount += amt;
      } else if (isPackagingSpend) {
        packagingPaymentsAmount += Math.abs(amt);
      }

      const preVatEq = amt > 0 ? Math.round((amt / 1.14) * 100) / 100 : undefined;
      let inferredReasonAr = '';
      if (amt > 0) {
        if (Math.abs(amt - 102.6) <= 0.15) {
          inferredReasonAr =
            'تعويض فرق حجم شحنة كبيرة (Light Bulky) بدل عادي/كبير (90 ج.م شحن + 14% ض.ق.م = 102.60 ج.م)';
        } else if (Math.abs(amt - 85.5) <= 0.15) {
          inferredReasonAr =
            'تعويض فرق حجم شحنة كبيرة (Light Bulky) بدل كيس أبيض XXL (75 ج.م شحن + 14% ض.ق.م = 85.50 ج.م)';
        } else if (Math.abs(amt - 17.1) <= 0.15) {
          inferredReasonAr =
            'تعويض فرق حجم كيس أبيض (XXL) بدل حجم عادي/كبير (15 ج.م شحن + 14% ض.ق.م = 17.10 ج.م)';
        } else if (Math.abs(amt - 15.96) <= 0.15) {
          inferredReasonAr =
            'تعويض فرق منطقة شحن — دلتا 91 ج.م بدل القاهرة 77 ج.م (14 ج.م + 14% ض.ق.م = 15.96 ج.م)';
        } else if (Math.abs(amt - 7.98) <= 0.15) {
          inferredReasonAr =
            'استرداد رسوم فتح/فحص شحنة (7 ج.م + 14% ض.ق.م = 7.98 ج.م)';
        } else if (Math.abs(amt - 70) <= 0.15 || Math.abs(amt - 79.8) <= 0.15) {
          inferredReasonAr = 'استرداد رسوم بيك أب مخصومة بالخطأ (70 ج.م)';
        } else {
          inferredReasonAr = `تعويض دعم فني (${preVatEq} ج.م قبل الضريبة + 14% ض.ق.م)`;
        }
      } else if (amt < 0) {
        if (isPackagingSpend) {
          inferredReasonAr = trackingNumber
            ? `خصم سداد خامات تغليف (بوليصة #${trackingNumber})`
            : 'خصم سداد خامات تغليف من رصيد النقاط';
        } else {
          inferredReasonAr = trackingNumber
            ? `خصم مصاريف شحن من رصيد النقاط (بوليصة #${trackingNumber})`
            : 'خصم مصاريف شحن من رصيد محفظة النقاط';
        }
      }

      const opForCredit = trackingNumber ? bostaOpMetaByKey.get(trackingNumber) : undefined;

      creditEntries.push({
        id: `${file.id}_cr_${entry.rowIndex}`,
        fileName: file.fileName,
        rowIndex: entry.rowIndex,
        businessId: businessId || undefined,
        transactionId: txId || `#${entry.rowIndex}`,
        trackingNumber: trackingNumber || undefined,
        manualBoundTracking: manualBoundTracking || undefined,
        date: dateStr,
        category: cat,
        categoryAr: translateCreditCategory(cat),
        subCategory: subCat || undefined,
        amount: amt,
        balance: bal,
        preVatEquivalent: preVatEq,
        inferredReasonAr: inferredReasonAr || undefined,
        matchStatus: amt < 0 ? 'spent_deduction' : 'surplus_unmatched_voucher',
        matchedAnomalyTrackingKey: trackingNumber || undefined,
        matchedAnomalyCustomerName: opForCredit?.customerName || undefined,
        matchedAnomalyProduct: opForCredit?.packageDescription || undefined,
        matchedAnomalyZone: opForCredit?.dropoffCity || undefined,
        matchedAnomalyDate: opForCredit?.deliveredAt || opForCredit?.updatedAt || opForCredit?.pickedUpDate || undefined,
        matchedAnomalyState: opForCredit?.deliveryState || undefined
      });
    });
  });

  // Cross-enrich packing/adjustment orderRef on Transactions ledger & cashouts from Bosta Credits tracking numbers
  if (creditEntries.length > 0 && ledgerRows.length > 0) {
    const creditTrackingByTxId = new Map<string, string>();
    const packingCreditsWithTracking = creditEntries.filter(
      cr =>
        Boolean(cr.trackingNumber) &&
        (cr.category.toLowerCase().includes('packing') ||
          cr.category.toLowerCase().includes('packaging'))
    );
    creditEntries.forEach(cr => {
      if (cr.transactionId && cr.trackingNumber) {
        creditTrackingByTxId.set(cr.transactionId, cr.trackingNumber);
      }
    });
    const resolveCreditTracking = (txId: string, date: string, amount: number, isPacking: boolean) => {
      const byId = creditTrackingByTxId.get(txId);
      if (byId) return byId;
      if (isPacking && date) {
        const hit = packingCreditsWithTracking.find(
          cr => cr.date === date && Math.abs(Math.abs(cr.amount) - Math.abs(amount)) <= 1
        );
        if (hit?.trackingNumber) return hit.trackingNumber;
      }
      return undefined;
    };
    ledgerRows.forEach(row => {
      if (row.orderRef) return;
      const hit = resolveCreditTracking(
        row.transactionId,
        row.date,
        row.amount,
        isPackingCat(row.category.toLowerCase())
      );
      if (hit) row.orderRef = hit;
    });
    transactionsEntries.forEach(tx => {
      tx.linkedAdjustmentItems?.forEach(item => {
        if (item.orderRef) return;
        const hit = resolveCreditTracking(
          item.transactionId,
          item.date,
          item.amount,
          item.kind === 'packing'
        );
        if (hit) item.orderRef = hit;
      });
    });
  }

  // Verify Bosta Credits wallet balance continuity using before/after multiset conservation
  const creditsWithBal = creditEntries.filter(r => r.balance !== null);
  let creditsIntegrityStatus: BostaCreditsAuditSummary['walletIntegrityStatus'] = 'single_or_empty';
  if (creditsWithBal.length >= 2) {
    const crAfterPool = new Map<number, number>();
    creditsWithBal.forEach(r => {
      const k = Math.round((r.balance as number) * 100);
      crAfterPool.set(k, (crAfterPool.get(k) || 0) + 1);
    });
    let crUnmatchedBefore = 0;
    creditsWithBal.forEach(r => {
      const expBefore = Math.round(((r.balance as number) - r.amount) * 100);
      let found = false;
      for (let d = 0; d <= 5; d++) {
        const kPlus = expBefore + d;
        const kMinus = expBefore - d;
        if ((crAfterPool.get(kPlus) || 0) > 0) {
          crAfterPool.set(kPlus, (crAfterPool.get(kPlus) || 1) - 1);
          found = true;
          break;
        }
        if (d > 0 && (crAfterPool.get(kMinus) || 0) > 0) {
          crAfterPool.set(kMinus, (crAfterPool.get(kMinus) || 1) - 1);
          found = true;
          break;
        }
      }
      if (!found) crUnmatchedBefore += 1;
    });
    creditsIntegrityStatus = crUnmatchedBefore <= 1 ? 'verified' : 'mismatch_found';
  }

  const matchedReady = filteredSheetRows.filter(r => r.category === 'matched_ready');
  const collectedUntransferred = filteredSheetRows.filter(
    r => r.category === 'collected_untransferred'
  );
  const notCollectedCustomer = filteredSheetRows.filter(
    r => r.category === 'not_collected_customer'
  );
  const inTransitInSheet = filteredSheetRows.filter(
    r => r.category === 'in_transit_sheet'
  );
  const shortPaid = filteredSheetRows.filter(r => r.category === 'short_paid');
  const overPaid = filteredSheetRows.filter(r => r.category === 'over_paid');
  const duplicates = filteredSheetRows.filter(r => r.category === 'duplicate');
  const notFound = filteredSheetRows.filter(r => r.category === 'not_found');

  // --- 4 Advanced Leak Hunters ---
  const compensatedOrderIdSet = new Set<string>();
  rawCompensations.forEach(c => {
    if (c.orderId && c.orderId !== '-') compensatedOrderIdSet.add(c.orderId);
    if (c.orderReference) compensatedOrderIdSet.add(c.orderReference);
  });

  const missingCompensationsRaw: MissingCompensationAlert[] = [];
  const seenMissingCompKeys = new Set<string>();
  const isLostOrDamagedText = (st: string, exc = '') => {
    const low = `${st} ${exc}`.toLowerCase();
    return (
      low.includes('lost') ||
      low.includes('damage') ||
      low.includes('stolen') ||
      low.includes('destroy') ||
      low.includes('missing') ||
      low.includes('مفقود') ||
      low.includes('تالف') ||
      low.includes('فقد') ||
      low.includes('تلف')
    );
  };

  sheetRows.forEach(r => {
    if (r.category === 'duplicate') return;
    if (seenMissingCompKeys.has(r.trackingKey)) return;
    const op = bostaOpMetaByKey.get(r.trackingKey);
    const lostByStatus = isLostOrDamagedText(r.sheetStatus, r.exceptionReason || op?.exceptionReason);
    const terminatedAfterPickup =
      r.sheetStatus.toLowerCase().includes('terminat') && Boolean(op?.pickedUpDate);
    if (!lostByStatus && !terminatedAfterPickup) return;
    if (compensatedOrderIdSet.has(r.trackingKey) || (r.businessRefKey && compensatedOrderIdSet.has(r.businessRefKey))) {
      return;
    }
    seenMissingCompKeys.add(r.trackingKey);
    const estVal =
      r.sheetGrossAmount > 0
        ? r.sheetGrossAmount
        : r.expectation?.expectedGrossCod || op?.codAmount || 0;
    missingCompensationsRaw.push({
      id: `mcomp_${r.trackingKey}`,
      trackingKey: r.trackingKey,
      orderNumber: r.matchedOrder?.orderNumber || r.businessRefKey,
      customerName: r.matchedOrder?.customerName || r.customerName || op?.customerName,
      customerPhone: r.phoneRaw || r.matchedOrder?.customerPhone || op?.phoneRaw,
      brandName: r.brandName || op?.brandName,
      dropoffCity: r.dropoffCity || op?.dropoffCity,
      packageDescription: r.packageDescription || op?.packageDescription,
      sheetStatus: r.sheetStatus,
      exceptionReason: r.exceptionReason || op?.exceptionReason,
      sheetDate: r.sheetDate || r.sheetDeliveredAt || op?.updatedAt,
      estimatedValue: Math.round(estVal * 100) / 100,
      matchedOrder: r.matchedOrder,
      reasonSummary: lostByStatus
        ? `الشحنة حالتها (${r.sheetStatus}) ولم يظهر لها أي تعويض في شيت التعويضات`
        : `شحنة منتهية (Terminated) بعد الاستلام من الراسل بدون تعويض مسجل`
    });
  });
  bostaOpMetaByKey.forEach(op => {
    if (seenMissingCompKeys.has(op.trackingKey)) return;
    const lostByStatus = isLostOrDamagedText(op.deliveryState, op.exceptionReason);
    const terminatedAfterPickup =
      op.deliveryState.toLowerCase().includes('terminat') && Boolean(op.pickedUpDate);
    if (!lostByStatus && !terminatedAfterPickup) return;
    if (compensatedOrderIdSet.has(op.trackingKey) || (op.businessRefKey && compensatedOrderIdSet.has(op.businessRefKey))) {
      return;
    }
    seenMissingCompKeys.add(op.trackingKey);
    const matchedOrder =
      (matchWithStoreOrders && (waybillMap.get(op.trackingKey) || orderNumberMap.get(op.trackingKey))) || null;
    const exp = matchedOrder ? expectationsByOrderId.get(matchedOrder.id) : undefined;
    missingCompensationsRaw.push({
      id: `mcomp_op_${op.trackingKey}`,
      trackingKey: op.trackingKey,
      orderNumber: matchedOrder?.orderNumber || op.businessRefKey,
      customerName: matchedOrder?.customerName || op.customerName,
      customerPhone: op.phoneRaw || matchedOrder?.customerPhone,
      brandName: op.brandName,
      dropoffCity: op.dropoffCity,
      packageDescription: op.packageDescription,
      sheetStatus: op.deliveryState,
      exceptionReason: op.exceptionReason,
      sheetDate: op.updatedAt || op.pickedUpDate,
      estimatedValue: Math.round((op.codAmount || exp?.expectedGrossCod || 0) * 100) / 100,
      matchedOrder,
      reasonSummary: lostByStatus
        ? `الشحنة في شيت الأوردرات بحالة (${op.deliveryState}) بدون تعويض`
        : `تم استلام الشحنة ثم أُغلقت (${op.deliveryState}) بدون إدراجها في جدول التعويضات`
    });
  });

  // Also flag Severely Under-Compensated Shipments (e.g. paid shipping-only refund instead of product value) inside Missing Compensations!
  underCompensatedRows.forEach(c => {
    if (!c.orderId || c.orderId === '-' || seenMissingCompKeys.has(`ucomp_${c.orderId}`)) return;
    seenMissingCompKeys.add(`ucomp_${c.orderId}`);
    missingCompensationsRaw.push({
      id: `mcomp_under_${c.orderId}_${c.compensationId}`,
      alertKind: 'under_compensated',
      trackingKey: c.orderId,
      orderNumber: c.matchedOrder?.orderNumber || c.orderReference,
      customerName: c.matchedOrder?.customerName || c.customerName,
      customerPhone: c.customerPhone || c.matchedOrder?.customerPhone,
      brandName: c.brandName,
      dropoffCity: c.dropoffCity,
      packageDescription: c.packageDescription,
      sheetStatus: `تعويض منقوص (+${c.compensationAmount} من ${c.expectedProductValue?.toLocaleString() || '-'})`,
      exceptionReason: `تعويض #${c.compensationId} (${c.orderStatusLabel})`,
      sheetDate: c.compensationDate,
      estimatedValue: c.shortfallAmount || 0,
      paidCompensationAmount: c.compensationAmount,
      matchedOrder: c.matchedOrder,
      reasonSummary: c.underCompReasonAr || `تعويض منقوص بقيمة ${c.compensationAmount} ج.م فقط`
    });
  });

  // Fee & Overweight Auditor (with Exact 7-Zone x 6-Size x 5-DeliveryType Bosta Rate Matrix + Size Inflation Detector + Hidden Surcharges + Cash Cycles Math Audit) + Online/FlexShip Auditor
  const feeAnomaliesRaw: FeeAnomalyAlert[] = [];
  const onlineFlexRaw: OnlineFlexAuditRow[] = [];
  const seenFeeKeys = new Set<string>();
  const seenOnlineFlexKeys = new Set<string>();
  const safeMaxFee = Math.max(20, Number(maxExpectedShippingFee) || 110);


  const resolveBostaServiceTypeId = (orderTypeRaw: string, statusRaw: string): BostaServiceTypeId => {
    const t = unwrapBostaDeliveryType(orderTypeRaw).trim().toLowerCase();
    const isRet = isReturnedOrUncollectedStatus(statusRaw);
    if (t.includes('cash') || t.includes('تحصيل') || t === '15') return 'cash_collection';
    if (isExchangeShipmentType(orderTypeRaw) || isExchangedStatusText(statusRaw)) {
      return isRet ? 'rto' : 'exchange';
    }
    if (isCustomerReturnPickupShipmentType(orderTypeRaw)) return 'customer_return_pickup';
    if (t === 'rto') return 'rto';
    return isRet ? 'rto' : 'send';
  };

  // Pre-scan Cash Cycles by normalized Package Description to detect when the exact same product
  // is normally shipped as Normal/Large/X-Large (tier 0) but inflated to Light Bulky / Heavy Bulky / XXL on specific orders!
  const normalizeDescKey = (desc: string): string =>
    desc
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');

  const sizeTierRank = (sizeId: BostaPackageSizeId): number => {
    if (sizeId === 'normal' || sizeId === 'large' || sizeId === 'xlarge') return 0; // Same base price in Bosta!
    if (sizeId === 'xxl') return 1;
    if (sizeId === 'light_bulky') return 2;
    return 3; // heavy_bulky
  };

  const descSizeCounts = new Map<
    string,
    { totalCount: number; standardTierCount: number; dominantStandardLabel: string }
  >();
  cashCycleFiles.forEach(file => {
    file.rows.forEach(entry => {
      const raw = entry.raw;
      const desc = String(pickCell(raw, undefined, ['package description', 'description']) || '').trim();
      const pkgSize = String(pickCell(raw, undefined, ['package size']) || '').trim();
      if (!desc || desc === 'N/A' || !pkgSize) return;
      const dKey = normalizeDescKey(desc);
      const sizeId = resolveBostaPackageSizeId(pkgSize);
      const cur = descSizeCounts.get(dKey) || {
        totalCount: 0,
        standardTierCount: 0,
        dominantStandardLabel: 'Normal / L / XL'
      };
      cur.totalCount += 1;
      if (sizeTierRank(sizeId) === 0) {
        cur.standardTierCount += 1;
        cur.dominantStandardLabel = pkgSize;
      }
      descSizeCounts.set(dKey, cur);
    });
  });

  cashCycleFiles.forEach(file => {
    file.rows.forEach(entry => {
      const raw = entry.raw;
      const tKey = normalizeTrackingCode(
        pickCell(raw, mapping.trackingCol, ['order id', 'tracking number', 'tracking'])
      );
      if (!tKey) return;
      const pkgSize = String(pickCell(raw, undefined, ['package size']) || '').trim();
      const pkgDesc = String(pickCell(raw, undefined, ['package description', 'description']) || '').trim();
      const { primaryType: feePrimaryType, oldType: feeOldType } = pickShipmentTypeCells(raw);
      const orderTypeRaw = feePrimaryType || 'SEND';
      const dropoffCity = String(pickCell(raw, undefined, ['dropoff city', 'drop off city']) || '').trim();
      const st = String(pickCell(raw, mapping.statusCol, ['order status', 'status']) || '').trim();
      const cod = parseNumericCell(pickCell(raw, mapping.grossAmountCol, ['cod', 'cod amount']));
      const onlineAmt = pickOnlinePaymentCell(raw);
      const depositAmt = pickDepositAmountCell(raw);
      const shippingFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['shipping fees'])));
      const insuranceFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['insurance fees'])));
      const openingFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['opening package fees'])));
      const testingFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['testing package fees'])));
      const collectionFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['collection fees'])));
      const nextDayFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['next day transfer fees'])));
      const posFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['pos fees'])));
      const codFeesCell = Math.abs(parseNumericCell(pickCell(raw, undefined, ['cod fees'])));
      const fulfillmentFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['fulfillment fees'])));
      const vat = Math.abs(parseNumericCell(pickCell(raw, undefined, ['vat'])));
      const flexAmt = parseNumericCell(pickCell(raw, undefined, ['flex ship amount']));
      const flexFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['flex ship fees'])));
      const zeroCodDiscountVal = Math.abs(parseNumericCell(pickCell(raw, undefined, ['0 cod discount'])));
      const bostaCreditsAmt = pickBostaCreditsCell(raw) || (pointsDeductedInCreditsByTracking.get(tKey) || 0);
      const discountsCredits =
        Math.abs(parseNumericCell(pickCell(raw, undefined, ['0 cod discount']))) +
        Math.abs(parseNumericCell(pickCell(raw, undefined, ['promotion discount']))) +
        bostaCreditsAmt +
        Math.abs(parseNumericCell(pickCell(raw, undefined, ['bundle discount'])));
      const totalFees = Math.abs(parseNumericCell(pickCell(raw, mapping.feesAmountCol, ['total fees', 'fees'])));
      const netVal = parseNumericCell(pickCell(raw, mapping.netAmountCol, ['net value', 'net payout', 'net']));
      const payStatus = String(pickCell(raw, mapping.paymentStatusCol, ['payment status'], ['flex']) || '').trim();
      const cashoutId = normalizeTrackingCode(pickCell(raw, mapping.cashoutIdCol, ['cash-out id', 'cashout id']));
      const brandName = String(pickCell(raw, undefined, ['business name', 'brand name']) || '').trim();
      const customerName = String(pickCell(raw, undefined, ['customer name', 'consignee name']) || '').trim();
      const phoneRaw = normalizePhoneKey(pickCell(raw, mapping.phoneCol, ['customer phone', 'consignee phone', 'phone']));
        const op = bostaOpMetaByKey.get(tKey);
        const matchedOrder =
          (matchWithStoreOrders && (waybillMap.get(tKey) || orderNumberMap.get(tKey))) || null;
        const exp = matchedOrder ? expectationsByOrderId.get(matchedOrder.id) : undefined;

        if (!seenFeeKeys.has(tKey)) {
          seenFeeKeys.add(tKey);
          const tags: string[] = [];
          const isRet = isReturnedOrUncollectedStatus(st);
          const isDeliveredRow = isExplicitDeliveredStatus(st);
          const effectiveFeeOrderType = resolveEffectiveShipmentType(
            feePrimaryType || orderTypeRaw,
            feeOldType,
            op?.sheetType,
            op?.oldType,
            matchedOrder
          );
          const isReplacementOrCrpType = isReplacementOrCrpShipmentType(
            effectiveFeeOrderType,
            feePrimaryType,
            feeOldType,
            op?.sheetType,
            op?.oldType,
            matchedOrder?.shipmentType,
            matchedOrder?.orderType,
            matchedOrder?.bostaDeliveryType
          );
          const effectiveCity = dropoffCity || op?.dropoffCity || '';
          const zoneId = resolveBostaZoneId(effectiveCity);
          const sizeId = resolveBostaPackageSizeId(pkgSize);
          const serviceId = resolveBostaServiceTypeId(effectiveFeeOrderType || 'SEND', st);

        const zoneMeta = BOSTA_ZONE_META.find(z => z.id === zoneId);
        const serviceMeta = BOSTA_SERVICE_TYPE_META.find(s => s.id === serviceId);

        const expectedBaseFee =
          zoneId && activeRateMatrix[zoneId]?.[sizeId]?.[serviceId] !== undefined
            ? activeRateMatrix[zoneId][sizeId][serviceId]
            : null;
        const expectedStandardTierFee =
          zoneId && activeRateMatrix[zoneId]?.normal?.[serviceId] !== undefined
            ? activeRateMatrix[zoneId].normal[serviceId]
            : null;

        // 1) Check if Shipping Fees (before VAT) exceed the exact Bosta Rate Plan for (Zone, Package Size, Service Type)
        let exactRateExcess = 0;
        if (expectedBaseFee !== null && shippingFees > expectedBaseFee + 1) {
          exactRateExcess = Math.round((shippingFees - expectedBaseFee) * 100) / 100;
          tags.push(
            `شحن أساسي (${shippingFees} ج.م) أعلى من خطة أسعار ${zoneMeta?.labelAr || effectiveCity} (${serviceMeta?.labelAr}: ${expectedBaseFee} ج.م، بفارق +${exactRateExcess} ج.م قبل الضريبة)`
          );
        }

        // 2) Check Package Size Inflation: e.g. same product shipped as Normal/Large/XL on other orders, but billed as Light Bulky (+90 EGP + 14% VAT = +102.60 EGP)!
        let sizeInflationExcessWithVat = 0;
        let dominantStandardSize: string | undefined;
        if (sizeTierRank(sizeId) > 0 && expectedStandardTierFee !== null) {
          const dStats = pkgDesc ? descSizeCounts.get(normalizeDescKey(pkgDesc)) : undefined;
          const baseSizeSurcharge = Math.max(0, shippingFees - expectedStandardTierFee);
          const withVatSurcharge = Math.round(baseSizeSurcharge * 1.14 * 100) / 100;
          if (dStats && dStats.standardTierCount > 0) {
            dominantStandardSize = dStats.dominantStandardLabel;
            sizeInflationExcessWithVat = withVatSurcharge;
            tags.push(
              `تضخيم حجم الشحنة إلى (${pkgSize}) رغم شحن نفس المنتج (${dStats.standardTierCount} مرة) بحجم (${dStats.dominantStandardLabel}) — فرق شحن +${baseSizeSurcharge} ج.م (+${withVatSurcharge} ج.م بالضريبة)`
            );
          } else if (baseSizeSurcharge > 0) {
            sizeInflationExcessWithVat = withVatSurcharge;
            tags.push(
              `علاوة حجم كبير (${pkgSize}): شحن ${shippingFees} ج.م بدلاً من ${expectedStandardTierFee} ج.م للحجم العادي (+${withVatSurcharge} ج.م بالضريبة)`
            );
          }
        }

        if (expectedBaseFee === null && totalFees > safeMaxFee && tags.length === 0) {
          tags.push(`إجمالي المصاريف فوق الحد العام (${safeMaxFee} ج.م)`);
        }

        // Radar #2: Delivered with 0 COD (missing 0 COD Discount and/or wrongful insurance/opening fees)
        let isZeroCodDeliveredAnomaly = false;
        let zeroCodExtraFeesWithVat = 0;
        if (
          isDeliveredRow &&
          cod === 0 &&
          onlineAmt === 0 &&
          depositAmt === 0 &&
          !isReplacementOrCrpType &&
          !st.toLowerCase().includes('deleted')
        ) {
          isZeroCodDeliveredAnomaly = true;
          zeroCodExtraFeesWithVat = Math.round((openingFees + insuranceFees) * 1.14 * 100) / 100;
          tags.push(
            `تسليم بـ 0 COD (صافي ${netVal} ج.م · فتح ${openingFees} + تأمين ${insuranceFees}${
              zeroCodDiscountVal === 0 ? ' · بدون 0 COD Discount' : ''
            })`
          );
        }

        // Radar #3: Insurance Fees deducted on Returned shipments OR > 1% on Delivered COD
        let isReturnedInsuranceAnomaly = false;
        let insuranceOverchargeWithVat = 0;
        if (isRet && insuranceFees > 0) {
          isReturnedInsuranceAnomaly = true;
          insuranceOverchargeWithVat = Math.round(insuranceFees * 1.14 * 100) / 100;
          tags.push(`تأمين مخصوم على مرتجع (${insuranceFees} ج.م + ضريبة = ${insuranceOverchargeWithVat} ج.م)`);
        } else if (!isRet && cod >= 600 && insuranceFees > 0 && (insuranceFees / cod) * 100 > 1.05) {
          const expectedMaxIns = Math.max(5, Math.round(cod * 0.01 * 100) / 100);
          if (insuranceFees > expectedMaxIns + 1) {
            insuranceOverchargeWithVat = Math.round((insuranceFees - expectedMaxIns) * 1.14 * 100) / 100;
            tags.push(
              `نسبة تأمين مرتفعة (${Math.round((insuranceFees / cod) * 1000) / 10}% = ${insuranceFees} ج.م بدل ${expectedMaxIns} ج.م)`
            );
          }
        }

        // Radar #4: Opening Package Fees (7.98 EGP) on Untouched Returns cross-checked with Exception Reason & Forward Attempts
        let isInvalidOpeningOnUntouchedReturn = false;
        const excReason = op?.exceptionReason || '';
        const fwdAttempts = op?.forwardAttemptsCount;
        const sheetRowNotesRaw = String(pickCell(raw, undefined, ['notes']) || '').trim();
        const orderNotes = op?.notes || (sheetRowNotesRaw && sheetRowNotesRaw !== 'N/A' ? sheetRowNotesRaw : '');
        const untouchedExcPattern =
          /no answer|did not answer|unreachable|phone closed|switched off|postpon|waiting for data|address|wrong|cancel.*before|not respond|لا يرد|لم يرد|مغلق|تأجيل|عنوان/i;
        if (isRet && (openingFees > 0 || testingFees > 0)) {
          const openingWithVatVal = Math.round((openingFees + testingFees) * 1.14 * 100) / 100;
          if ((typeof fwdAttempts === 'number' && fwdAttempts === 0) || untouchedExcPattern.test(excReason)) {
            isInvalidOpeningOnUntouchedReturn = true;
            tags.push(
              `خصم فتح شحنة باطل (${openingWithVatVal} ج.م) — لم يفتحها العميل (${
                excReason || `محاولات: ${fwdAttempts ?? 0}`
              })`
            );
          } else {
            tags.push(
              `رسوم فتح/فحص شحنة على مرتجع (${openingFees + testingFees} ج.م + ضريبة${
                excReason ? ` · ${excReason}` : ''
              })`
            );
          }
        }

        // Radar #4B: Opening/Testing Fees deducted despite Notes explicitly forbidding inspection ("غير مسموح بالمعاينة")
        const forbiddenOpeningPattern =
          /غير مسموح بالمعاينة|ممنوع المعاينة|ممنوع فتح|لا يسمح بالفتح|بدون معاينة|without opening|no opening|do not open|disallow.*open|not allowed to open/i;
        let isForbiddenOpenFeeAnomaly = false;
        if (orderNotes && forbiddenOpeningPattern.test(orderNotes) && (openingFees > 0 || testingFees > 0)) {
          isForbiddenOpenFeeAnomaly = true;
          const openWithVatVal = Math.round((openingFees + testingFees) * 1.14 * 100) / 100;
          tags.push(
            `خصم فتح شحنة (${openWithVatVal} ج.م) رغم أن ملاحظات البوليصة تمنع المعاينة ("${orderNotes}")`
          );
        }

        if (nextDayFees > 0) tags.push(`تحويل سريع Next-Day (${nextDayFees} ج.م)`);
        if (posFees > 0) tags.push(`رسوم POS (${posFees} ج.م)`);
        if (collectionFees > 0) tags.push(`Collection Fees (${collectionFees} ج.م)`);
        if (fulfillmentFees > 0) tags.push(`Fulfillment (${fulfillmentFees} ج.م)`);
        if (cod === 0 && codFeesCell > 0) tags.push('رسوم COD على أوردر بـ 0 كاش');
        if (matchWithStoreOrders && exp && exp.expectedCarrierFees > 0 && totalFees - exp.expectedCarrierFees > toleranceEgp) {
          tags.push('أعلى من تسعيرة الطلب');
        }
        if (!isRet && cod > 0 && totalFees / cod > 0.35 && totalFees > 80) {
          tags.push('رسوم > 35% من التحصيل');
        }
        const computedRowNet =
          Math.round((cod + onlineAmt + depositAmt + discountsCredits + flexAmt - totalFees) * 100) / 100;
        const mathDiff = Math.round((netVal - computedRowNet) * 100) / 100;
        if (Math.abs(mathDiff) > 1.5) {
          tags.push(`خلل معادلة الشيت (${mathDiff > 0 ? '+' : ''}${mathDiff} ج.م)`);
        }

        if (tags.length > 0) {
          const exactRateExcessWithVat = Math.round(exactRateExcess * 1.14 * 100) / 100;
          const returnOpenWithVat = isRet ? Math.round((openingFees + testingFees) * 1.14 * 100) / 100 : 0;
          const forbiddenNonReturnOpenWithVat =
            !isRet && isForbiddenOpenFeeAnomaly
              ? Math.round((openingFees + testingFees) * 1.14 * 100) / 100
              : 0;
          const surchargeExcess =
            Math.round(
              ((nextDayFees + posFees + collectionFees) * 1.14 +
                returnOpenWithVat +
                forbiddenNonReturnOpenWithVat +
                insuranceOverchargeWithVat +
                (isZeroCodDeliveredAnomaly &&
                returnOpenWithVat === 0 &&
                insuranceOverchargeWithVat === 0 &&
                forbiddenNonReturnOpenWithVat === 0
                  ? zeroCodExtraFeesWithVat
                  : 0)) *
                100
            ) / 100;

          const itemizedOvercharge =
            Math.round((exactRateExcessWithVat + sizeInflationExcessWithVat + surchargeExcess) * 100) / 100;

          const overEst =
            itemizedOvercharge > 0
              ? itemizedOvercharge
              : totalFees > safeMaxFee
              ? Math.round((totalFees - safeMaxFee) * 100) / 100
              : Math.abs(mathDiff) > 1.5
              ? Math.abs(mathDiff)
              : Math.round(Math.max(0, totalFees - (exp?.expectedCarrierFees || 0)) * 100) / 100;

          const rateAndSizeOverchargeWithVat =
            Math.round((exactRateExcessWithVat + sizeInflationExcessWithVat) * 100) / 100;
          const isRateOrSizeOvercharge = rateAndSizeOverchargeWithVat > 0;

          feeAnomaliesRaw.push({
            id: `fee_${tKey}`,
            trackingKey: tKey,
            customerName: matchedOrder?.customerName || customerName,
            customerPhone: phoneRaw || matchedOrder?.customerPhone,
            brandName,
            dropoffCity: effectiveCity || undefined,
            zoneLabelAr: zoneMeta?.labelAr,
            packageDescription: pkgDesc || op?.packageDescription || undefined,
            packageSize: pkgSize || '-',
            dominantProductSize: dominantStandardSize,
            orderType: effectiveFeeOrderType || orderTypeRaw || op?.sheetType || 'SEND',
            serviceLabelAr: serviceMeta?.labelAr,
            sheetStatus: st,
            sheetCashoutId: cashoutId || undefined,
            sheetGrossAmount: cod,
            sheetFeesAmount: totalFees,
            shippingFees,
            expectedBaseShippingFee: expectedBaseFee ?? undefined,
            expectedNormalSizeShippingFee: expectedStandardTierFee ?? undefined,
            insuranceFees,
            openingPackageFees: openingFees,
            vat,
            nextDayFees: nextDayFees || undefined,
            posFees: posFees || undefined,
            collectionFees: collectionFees || undefined,
            zoneExpectedShippingMax: expectedBaseFee ?? undefined,
            mathCheckDiff: Math.abs(mathDiff) > 1.5 ? mathDiff : undefined,
            otherFees: Math.round(Math.max(0, totalFees - shippingFees - insuranceFees - openingFees - vat) * 100) / 100,
            expectedLimit: expectedBaseFee ?? safeMaxFee,
            overchargeEstimate: overEst,
            rateAndSizeOverchargeWithVat,
            netUncompensatedOvercharge: overEst,
            isRateOrSizeOvercharge,
            isReturnedInsuranceAnomaly,
            isInvalidOpeningOnUntouchedReturn,
            isForbiddenOpenFeeAnomaly,
            isZeroCodDeliveredAnomaly,
            orderNotes: orderNotes || undefined,
            exceptionReason: excReason || undefined,
            forwardAttempts: typeof fwdAttempts === 'number' ? fwdAttempts : undefined,
            compensatedInCredits: false,
            anomalyTags: tags,
            matchedOrder,
            reasonSummary: `${tags.join(' + ')} — إجمالي رسوم الشيت ${totalFees.toLocaleString()} ج.م`
          });
        }
      }

      if ((onlineAmt > 0 || depositAmt > 0 || flexAmt !== 0 || flexFees > 0) && !seenOnlineFlexKeys.has(tKey)) {
        seenOnlineFlexKeys.add(tKey);
        const notPaid = isExplicitNotPaid(payStatus) || !cashoutId;
        const isRet = isReturnedOrUncollectedStatus(st);
        const flag: OnlineFlexAuditRow['statusFlag'] =
          (onlineAmt > 0 || depositAmt > 0) && notPaid
            ? 'untransferred_online'
            : isRet && (flexAmt !== 0 || flexFees > 0)
            ? 'returned_with_flex'
            : op?.hasFlexShip && op.flexShipPaid === false && flexFees > 0 && flexAmt === 0
            ? 'unpaid_flex'
            : 'settled_ok';
        onlineFlexRaw.push({
          id: `oflex_${tKey}`,
          trackingKey: tKey,
          customerName: matchedOrder?.customerName || customerName || op?.customerName,
          customerPhone: phoneRaw || op?.phoneRaw,
          brandName: brandName || op?.brandName,
          sheetStatus: st,
          sheetPaymentStatus: payStatus || undefined,
          sheetCashoutId: cashoutId || undefined,
          onlinePaymentAmount: onlineAmt,
          depositAmount: depositAmt,
          hasFlexShip: Boolean(op?.hasFlexShip || flexAmt !== 0 || flexFees !== 0),
          flexShipPaid: op?.flexShipPaid,
          flexShipValue: op?.flexShipValue || Math.abs(flexAmt),
          flexShipAmount: flexAmt,
          flexShipFees: flexFees,
          sheetNetPayout: netVal,
          statusFlag: flag,
          matchedOrder,
          reasonSummary:
            flag === 'unpaid_flex'
              ? 'تم احتساب رسوم FlexShip ولم يظهر تحصيلها من العميل'
              : flag === 'untransferred_online'
              ? `دفع أونلاين/مقدم (${(onlineAmt + depositAmt).toLocaleString()} ج.م) ولم يُحوّل في دفعة بنكية بعد`
              : flag === 'returned_with_flex'
              ? `مرتجع مع استقطاع/تسوية FlexShip (${flexAmt.toLocaleString()} ج.م · رسوم ${flexFees} ج.م)`
              : `مدفوع ومسوى في دفعة (${cashoutId || payStatus})`
        });
      }
    });
  });

  // Catch FlexShip & Online Payment orders in Deliveries Export when not yet in Cash Cycles
  bostaOpMetaByKey.forEach(op => {
    if (seenOnlineFlexKeys.has(op.trackingKey)) return;
    const opOnlineAmt = op.onlinePaymentAmount || 0;
    const opDepositAmt = op.depositAmount || 0;
    const hasOpOnline = opOnlineAmt > 0 || opDepositAmt > 0 || Boolean(op.isCarrierOnlinePayment);
    if (op.flexShipPaid !== true && !hasOpOnline) return;
    seenOnlineFlexKeys.add(op.trackingKey);
    const matchedOrder =
      (matchWithStoreOrders && (waybillMap.get(op.trackingKey) || orderNumberMap.get(op.trackingKey))) || null;
    const effectiveOnlineVal =
      opOnlineAmt > 0
        ? opOnlineAmt
        : op.isCarrierOnlinePayment && op.codAmount > 0
        ? op.codAmount
        : 0;
    onlineFlexRaw.push({
      id: `oflex_op_${op.trackingKey}`,
      trackingKey: op.trackingKey,
      customerName: matchedOrder?.customerName || op.customerName,
      customerPhone: op.phoneRaw,
      brandName: op.brandName,
      sheetStatus: op.deliveryState,
      onlinePaymentAmount: effectiveOnlineVal,
      depositAmount: opDepositAmt,
      hasFlexShip: Boolean(op.flexShipPaid),
      flexShipPaid: op.flexShipPaid,
      flexShipValue: op.flexShipValue,
      flexShipAmount: 0,
      flexShipFees: 0,
      sheetNetPayout: 0,
      statusFlag: isReturnedOrUncollectedStatus(op.deliveryState) && op.flexShipPaid ? 'returned_with_flex' : 'untransferred_online',
      matchedOrder,
      reasonSummary: hasOpOnline
        ? `دفع العميل لشركة الشحن أونلاين (${(effectiveOnlineVal + opDepositAmt).toLocaleString()} ج.م${
            op.carrierPaymentMethod ? ` · ${op.carrierPaymentMethod}` : ''
          }) ولم يظهر تسويتها في Cash Cycles بعد`
        : `دفع العميل رسوم FlexShip (${op.flexShipValue} ج.م) ولم يظهر تسويتها في Cash Cycles بعد`
    });
  });

  // Stuck Returns & Hub Exceptions Hunter (Inventories stuck at Bosta Hubs — excluding completed Returned to origin/business)
  const stuckReturnsRaw: StuckReturnAlert[] = [];
  bostaOpMetaByKey.forEach(op => {
    const low = op.deliveryState.toLowerCase();
    const excLow = (op.exceptionReason || '').toLowerCase();
    const isCompletedFinal =
      isExchangedAndReturnedStatusText(low) ||
      low.includes('returned to business') ||
      low.includes('returned to origin') ||
      low === 'returned' ||
      low.includes('delivered') ||
      low.includes('deleted') ||
      low.includes('canceled') ||
      low.includes('cancelled') ||
      low.includes('terminat');
    if (isCompletedFinal) return;

    const isExceptionOrCancel =
      low.includes('exception') ||
      low.includes('hold') ||
      low.includes('fail') ||
      excLow.includes('cancel') ||
      excLow.includes('postpon') ||
      excLow.includes('damage') ||
      excLow.includes('lost') ||
      Boolean(op.expectedReturnDate) ||
      op.returnAttemptsCount > 0 ||
      op.onHoldTrials > 0;
    const isReturning = low.includes('returning');

    let daysOverdue = 0;
    if (op.expectedReturnDate) {
      const expMs = new Date(op.expectedReturnDate).getTime();
      if (Number.isFinite(expMs) && nowMs > expMs) {
        daysOverdue = Math.floor((nowMs - expMs) / 86400000);
      }
    }
    let daysSincePickup = 0;
    if (op.pickedUpDate) {
      const pickMs = new Date(op.pickedUpDate).getTime();
      if (Number.isFinite(pickMs) && nowMs > pickMs) {
        daysSincePickup = Math.floor((nowMs - pickMs) / 86400000);
      }
    }
    if (daysOverdue === 0 && (op.updatedAt || op.pickedUpDate)) {
      const refMs = new Date(op.updatedAt || op.pickedUpDate).getTime();
      if (Number.isFinite(refMs) && nowMs > refMs) {
        const diff = Math.floor((nowMs - refMs) / 86400000);
        if (diff >= graceDaysForInTransit) daysOverdue = diff;
      }
    }
    if (daysOverdue === 0 && daysSincePickup >= graceDaysForInTransit) {
      daysOverdue = daysSincePickup;
    }

    if (!isReturning && !isExceptionOrCancel && daysSincePickup < graceDaysForInTransit) return;

    const matchedOrder =
      (matchWithStoreOrders && (waybillMap.get(op.trackingKey) || orderNumberMap.get(op.trackingKey))) || null;
    const wrongWarehouseNote = wrongReturnWarehouseNoteByTracking.get(op.trackingKey);
    stuckReturnsRaw.push({
      id: `stuck_${op.trackingKey}`,
      trackingKey: op.trackingKey,
      customerName: matchedOrder?.customerName || op.customerName,
      customerPhone: op.phoneRaw || matchedOrder?.customerPhone,
      brandName: op.brandName,
      dropoffCity: op.dropoffCity,
      packageDescription: op.packageDescription,
      sheetStatus: op.deliveryState,
      currentHub: op.currentHub,
      exceptionReason: op.exceptionReason,
      expectedReturnDate: op.expectedReturnDate || undefined,
      updatedAt: op.updatedAt || undefined,
      daysOverdue,
      returnAttemptsCount: op.returnAttemptsCount,
      onHoldTrials: op.onHoldTrials,
      codAmount: op.codAmount || matchedOrder?.totalPrice || 0,
      matchedOrder,
      wrongReturnWarehouseNote: wrongWarehouseNote || undefined,
      reasonSummary:
        wrongWarehouseNote
          ? `${wrongWarehouseNote} — ${op.deliveryState}${op.currentHub ? ` في ${op.currentHub}` : ''}`
          : low.includes('received at warehouse')
          ? `وصلت مخزن بوسطة (${op.currentHub || 'Hub'}) — لم ترجع لمخزنك بعد! (${op.deliveryState}${op.exceptionReason ? ` · ${op.exceptionReason}` : ''})`
          : op.expectedReturnDate && daysOverdue > 0
          ? `تأخر عن موعد الإرجاع المتوقع (${op.expectedReturnDate}) بـ ${daysOverdue} يوم في ${op.currentHub || 'بوسطة'}`
          : `شحنة معلقة (${op.deliveryState}) في ${op.currentHub || 'بوسطة'}${op.exceptionReason ? ` — ${op.exceptionReason}` : daysSincePickup > 0 ? ` (منذ ${daysSincePickup} يوم من الاستلام)` : ''}`
    });
  });

  const filterByBrand = <T extends { brandName?: string }>(arr: T[]): T[] =>
    normalizedBrandFilter === 'all'
      ? arr
      : arr.filter(item => normalizeBrandKey(item.brandName) === normalizedBrandFilter);

  // Zero-Attempt Return Hunter (Returned with 0 forward delivery attempts while shipping was deducted)
  const zeroAttemptRaw: ZeroAttemptReturnAlert[] = [];
  bostaOpMetaByKey.forEach(op => {
    const low = op.deliveryState.toLowerCase();
    if (low.includes('deleted') || low.includes('canceled') || low.includes('cancelled')) return;
    if (!isReturnedOrUncollectedStatus(op.deliveryState)) return;
    if (op.forwardAttemptsCount !== 0) return;

    const cc = cashCyclesByKey.get(op.trackingKey);
    const feesDeducted = cc ? Math.abs(cc.fees) : 0;
    const preVatShippingFees = cc ? Math.abs(cc.shippingFees) : 0;
    const matchedOrder =
      (matchWithStoreOrders && (waybillMap.get(op.trackingKey) || orderNumberMap.get(op.trackingKey))) || null;
    const isPickByFee = isBostaPickAndChooseReturnFeeFingerprint(feesDeducted, preVatShippingFees);
    const isPickAndChoose =
      isPickByFee ||
      isPickAndChooseShipmentType(
        op.sheetType,
        op.oldType,
        cc?.orderType,
        cc?.oldType,
        matchedOrder?.shipmentType,
        matchedOrder?.bostaDeliveryType,
        op.notes
      );
    if (isPickAndChoose && !isPickAndChooseShipmentType(op.sheetType, op.oldType)) {
      op.sheetType = 'PICK_AND_CHOOSE';
      if (!op.oldType) op.oldType = 'PICK_AND_CHOOSE';
    }
    const isExchange =
      !isPickAndChoose &&
      isExchangeShipmentType(
        op.sheetType,
        op.oldType,
        cc?.orderType,
        cc?.oldType,
        matchedOrder?.shipmentType,
        matchedOrder?.orderType,
        matchedOrder?.bostaDeliveryType
      );
    if (
      !isPickAndChoose &&
      !isExchange &&
      isCustomerReturnPickupShipmentType(
        op.sheetType,
        op.oldType,
        cc?.orderType,
        cc?.oldType,
        matchedOrder?.shipmentType,
        matchedOrder?.orderType,
        matchedOrder?.bostaDeliveryType
      )
    ) {
      return;
    }

    const rawExc = (op.exceptionReason || matchedOrder?.bostaReason || '').trim();
    const translatedExc = rawExc ? translateBostaExceptionReason(rawExc) || rawExc : '';
    const isOutOfCoverage =
      isOutOfCoverageExceptionText(rawExc, translatedExc, op.notes, matchedOrder?.notes) ||
      (!rawExc && op.forwardAttemptsCount === 0 && (op.returnAttemptsCount > 0 || op.totalAttemptsCount >= 1));
    const displayExceptionReason = translatedExc
      ? rawExc && translatedExc !== rawExc && !translatedExc.toLowerCase().includes(rawExc.toLowerCase())
        ? `${translatedExc} (${rawExc})`
        : translatedExc
      : isOutOfCoverage
      ? 'خارج نطاق التغطية (Out of coverage — عادت مرتجع بـ 0 محاولة تسليم)'
      : undefined;
    if (!op.exceptionReason && displayExceptionReason) {
      op.exceptionReason = displayExceptionReason;
    }

    const resolvedShipmentType = isPickAndChoose
      ? 'PICK_AND_CHOOSE'
      : isExchange
      ? 'EXCHANGE'
      : resolveEffectiveShipmentType(op.sheetType, op.oldType, cc?.orderType, cc?.oldType, matchedOrder) || 'SEND';
    const typeLabelAr = isPickAndChoose
      ? 'شحنة توصيل جزئي (PICK_AND_CHOOSE)'
      : isExchange
      ? 'شحنة استبدال (EXCHANGE)'
      : 'شحنة';
    const excDiagAr = isOutOfCoverage
      ? 'بسبب خارج نطاق التغطية'
      : displayExceptionReason
      ? `(${displayExceptionReason})`
      : '';

    zeroAttemptRaw.push({
      id: `zatt_${op.trackingKey}`,
      trackingKey: op.trackingKey,
      customerName: matchedOrder?.customerName || op.customerName,
      customerPhone: op.phoneRaw || matchedOrder?.customerPhone,
      brandName: op.brandName,
      dropoffCity: op.dropoffCity,
      sheetStatus: op.deliveryState,
      shipmentType: resolvedShipmentType,
      oldType: op.oldType || cc?.oldType || undefined,
      isPickAndChoose: isPickAndChoose || undefined,
      isExchangeShipment: isExchange || undefined,
      exceptionReason: displayExceptionReason,
      translatedExceptionReason: translatedExc || (isOutOfCoverage ? 'خارج نطاق التغطية' : undefined),
      isOutOfCoverage: isOutOfCoverage || undefined,
      forwardAttempts: op.forwardAttemptsCount,
      totalAttempts: Math.max(0, op.totalAttemptsCount),
      returnAttempts: op.returnAttemptsCount > 0 ? op.returnAttemptsCount : undefined,
      shippingFeesDeducted: feesDeducted,
      sheetCashoutId: cc?.cashoutId || undefined,
      matchedOrder,
      reasonSummary: `${typeLabelAr} مرتجعة (${op.deliveryState})${
        excDiagAr ? ` ${excDiagAr}` : ''
      } بعدد 0 محاولة توصيل للعميل${
        feesDeducted > 0
          ? ` — تم خصم ${feesDeducted.toLocaleString()} ج.م رسوم شحن${
              isPickAndChoose ? ' (تعريفة توصيل جزئي + مرتجع)' : ''
            } دون أي محاولة تسليم!`
          : ''
      }`
    });
  });

  // Internal Fraud, Staff Tampering & Cross-Sheet Conflict Hunter
  const internalFraudRaw: InternalFraudAlert[] = [];
  const seenFraudKeys = new Set<string>();
  const nonDeletedRowsByRef = new Map<string, SheetAuditRow[]>();
  const nonDeletedRowsByPhone = new Map<string, SheetAuditRow[]>();

  sheetRows.forEach(row => {
    const stLow = row.sheetStatus.toLowerCase();
    const isCancelledOrDel = stLow.includes('deleted') || stLow.includes('canceled') || stLow.includes('cancelled');

    if (row.businessRefKey && !isCancelledOrDel) {
      const list = nonDeletedRowsByRef.get(row.businessRefKey) || [];
      if (!list.some(x => x.trackingKey === row.trackingKey)) list.push(row);
      nonDeletedRowsByRef.set(row.businessRefKey, list);
    }
    if (row.phoneRaw && !isCancelledOrDel && row.sheetGrossAmount > 0) {
      const list = nonDeletedRowsByPhone.get(row.phoneRaw) || [];
      if (!list.some(x => x.trackingKey === row.trackingKey)) list.push(row);
      nonDeletedRowsByPhone.set(row.phoneRaw, list);
    }

    if (row.category === 'duplicate') return;

    // 1. Cross-sheet Status Conflict (Deliveries says Delivered vs Cash Cycles says Returned/Terminated or vice versa)
    const op = bostaOpMetaByKey.get(row.trackingKey);
    const cc = cashCyclesByKey.get(row.trackingKey);
    if (op && cc) {
      const opDelivered = isExplicitDeliveredStatus(op.deliveryState);
      const opReturned = isReturnedOrUncollectedStatus(op.deliveryState);
      const ccDelivered = isExplicitDeliveredStatus(cc.orderStatus);
      const ccReturned = isReturnedOrUncollectedStatus(cc.orderStatus);
      if ((opDelivered && ccReturned) || (opReturned && ccDelivered)) {
        const fKey = `conflict_${row.trackingKey}`;
        if (!seenFraudKeys.has(fKey)) {
          seenFraudKeys.add(fKey);
          internalFraudRaw.push({
            id: fKey,
            fraudType: 'status_conflict_between_sheets',
            severity: 'high',
            trackingKey: row.trackingKey,
            orderNumber: row.matchedOrder?.orderNumber || row.businessRefKey,
            customerName: row.matchedOrder?.customerName || row.customerName,
            customerPhone: row.phoneRaw,
            brandName: row.brandName,
            storeAmount: cc.cod || op.codAmount,
            bostaAmount: cc.net,
            financialRiskAmount: Math.max(op.codAmount, cc.cod, Math.abs(cc.net)),
            storeStatus: op.deliveryState,
            bostaStatus: cc.orderStatus,
            sheetDate: row.sheetDate,
            matchedOrder: row.matchedOrder,
            reasonSummary: `تعارض صريح بين شيتات بوسطة: حالة Deliveries (${op.deliveryState}) عكس حالة Cash Cycles (${cc.orderStatus})`
          });
        }
      }
    }

    // 2. Store Order vs Bosta Tampering (when ON mode is active & matchedOrder exists)
    if (matchWithStoreOrders && row.matchedOrder && row.expectation) {
      const order = row.matchedOrder;
      const exp = row.expectation;
      const orderCancelled = isOrderCancelledOrReturned(order);
      const bostaDelivered = isExplicitDeliveredStatus(row.sheetStatus);

      if (orderCancelled && bostaDelivered) {
        const fKey = `cancelled_del_${row.trackingKey}`;
        if (!seenFraudKeys.has(fKey)) {
          seenFraudKeys.add(fKey);
          internalFraudRaw.push({
            id: fKey,
            fraudType: 'cancelled_in_store_delivered_in_bosta',
            severity: 'critical',
            trackingKey: row.trackingKey,
            orderNumber: order.orderNumber,
            customerName: order.customerName,
            customerPhone: order.customerPhone,
            brandName: row.brandName,
            storeAmount: exp.expectedGrossCod,
            bostaAmount: row.sheetGrossAmount,
            financialRiskAmount: Math.max(exp.expectedGrossCod, row.sheetGrossAmount),
            storeStatus: order.status,
            bostaStatus: row.sheetStatus,
            sheetDate: row.sheetDate || row.sheetDeliveredAt,
            matchedOrder: order,
            reasonSummary: `تلاعب خطير: الأوردر #${order.orderNumber} مسجل في المتجر (${order.status}) لكنه مُسلّم في بوسطة (COD ${row.sheetGrossAmount.toLocaleString()} ج.م)`
          });
        }
      }

      const isReplacementType =
        Boolean(row.isExchangeShipment) ||
        Boolean(row.isCustomerReturnPickup) ||
        isReplacementOrCrpShipmentType(
          row.sheetType,
          row.oldType,
          op?.sheetType,
          op?.oldType,
          order.shipmentType,
          order.orderType,
          order.bostaDeliveryType
        );
      const hasRowOnlineCover =
        Boolean(row.isCarrierOnlinePayment) ||
        (row.onlinePaymentAmount || 0) > 0 ||
        (row.depositAmount || 0) > 0;
      if (
        !exp.isPrepaidOrPos &&
        !hasRowOnlineCover &&
        (Number(order.advancePayment) || 0) === 0 &&
        !isCancelledOrDel &&
        !isReplacementType &&
        exp.expectedGrossCod > 50 &&
        row.sheetGrossAmount < exp.expectedGrossCod - Math.max(toleranceEgp, 25)
      ) {
        const fKey = `cod_down_${row.trackingKey}`;
        if (!seenFraudKeys.has(fKey)) {
          seenFraudKeys.add(fKey);
          const diff = Math.round((exp.expectedGrossCod - row.sheetGrossAmount) * 100) / 100;
          internalFraudRaw.push({
            id: fKey,
            fraudType: 'cod_downgraded_or_zero',
            severity: row.sheetGrossAmount === 0 ? 'critical' : 'high',
            trackingKey: row.trackingKey,
            orderNumber: order.orderNumber,
            customerName: order.customerName,
            customerPhone: order.customerPhone,
            brandName: row.brandName,
            storeAmount: exp.expectedGrossCod,
            bostaAmount: row.sheetGrossAmount,
            financialRiskAmount: diff,
            storeStatus: order.status,
            bostaStatus: row.sheetStatus,
            sheetDate: row.sheetDate,
            matchedOrder: order,
            reasonSummary:
              row.sheetGrossAmount === 0
                ? `خطر تلاعب: الأوردر #${order.orderNumber} قيمته بالمتجر ${exp.expectedGrossCod.toLocaleString()} ج.م واتشحن على بوسطة بـ 0 ج.م COD!`
                : `تخفيض قيمة التحصيل: بالمتجر ${exp.expectedGrossCod.toLocaleString()} ج.م وعلى بوسطة ${row.sheetGrossAmount.toLocaleString()} ج.م فقط (فارق ${diff.toLocaleString()} ج.م)`
          });
        }
      }

      if (
        !exp.isPrepaidOrPos &&
        (order.status === 'تم_التحصيل' || order.paymentStatus === 'مدفوع') &&
        !order.codPayoutBatchId &&
        row.category === 'collected_untransferred'
      ) {
        const fKey = `settled_nocashout_${row.trackingKey}`;
        if (!seenFraudKeys.has(fKey)) {
          seenFraudKeys.add(fKey);
          internalFraudRaw.push({
            id: fKey,
            fraudType: 'settled_in_store_no_cashout',
            severity: 'high',
            trackingKey: row.trackingKey,
            orderNumber: order.orderNumber,
            customerName: order.customerName,
            customerPhone: order.customerPhone,
            brandName: row.brandName,
            storeAmount: exp.expectedNetPayout,
            bostaAmount: row.sheetNetPayout,
            financialRiskAmount: Math.max(row.sheetNetPayout, exp.expectedNetPayout),
            storeStatus: `${order.status} / ${order.paymentStatus}`,
            bostaStatus: `${row.sheetPaymentStatus || 'Not Paid'} (بدون Cash-out)`,
            sheetDate: row.sheetDate,
            matchedOrder: order,
            reasonSummary: `مُقفل بالمتجر (${order.status}) بدون رقم دفعة، وشيت بوسطة يثبت أنه لم يُحوّل بعد (${row.sheetPaymentStatus || 'Not Paid'})`
          });
        }
      }
    }

    // 2b. Sheet-Intrinsic Fraud & Typo Traps (Works in BOTH ON & OFF modes!)
    const rowDelivered = isExplicitDeliveredStatus(row.sheetStatus);
    const isRowReplacementOrCrp =
      Boolean(row.isExchangeShipment) ||
      Boolean(row.isCustomerReturnPickup) ||
      isReplacementOrCrpShipmentType(
        row.sheetType,
        row.oldType,
        op?.sheetType,
        op?.oldType,
        row.matchedOrder?.shipmentType,
        row.matchedOrder?.orderType,
        row.matchedOrder?.bostaDeliveryType
      );
    const prodDescForCod = row.packageDescription || op?.packageDescription || '';
    const prodCodBaseline = prodDescForCod
      ? productMedianCodMap.get(normalizeProdDescKey(prodDescForCod))
      : undefined;
    const baselineMedian = prodCodBaseline?.medianCod || 0;

    // Case I: Delivered with 0 EGP COD & 0 Online/Deposit (e.g. typo or unauthorized 0-COD dispatch while deducting shipping fees)
    const hasOnlineOrFlexCover =
      Boolean(row.isCarrierOnlinePayment) ||
      (row.onlinePaymentAmount || 0) > 0 ||
      (row.depositAmount || 0) > 0 ||
      Boolean(row.hasFlexShip) ||
      (row.feeBreakdown?.flexShipAmount || 0) > 0 ||
      Boolean(onlineFlexRaw.find(o => o.trackingKey === row.trackingKey && (o.onlinePaymentAmount > 0 || o.depositAmount > 0)));
    if (
      rowDelivered &&
      row.sheetGrossAmount === 0 &&
      !isCancelledOrDel &&
      !isRowReplacementOrCrp &&
      !hasOnlineOrFlexCover &&
      (!matchWithStoreOrders || !row.matchedOrder || !row.expectation?.isPrepaidOrPos)
    ) {
      const fKey = `cod_down_${row.trackingKey}`;
      if (!seenFraudKeys.has(fKey)) {
        seenFraudKeys.add(fKey);
        const estProductVal =
          baselineMedian > 0
            ? baselineMedian
            : Math.abs(row.sheetNetPayout || row.sheetFeesAmount);
        internalFraudRaw.push({
          id: fKey,
          fraudType: 'cod_downgraded_or_zero',
          severity: 'critical',
          trackingKey: row.trackingKey,
          orderNumber: row.matchedOrder?.orderNumber || row.businessRefKey,
          customerName: row.matchedOrder?.customerName || row.customerName,
          customerPhone: row.phoneRaw,
          brandName: row.brandName,
          storeAmount: baselineMedian,
          bostaAmount: 0,
          financialRiskAmount: Math.round(estProductVal * 100) / 100,
          storeStatus: baselineMedian > 0 ? `متوسط المنتج ${baselineMedian.toLocaleString()} ج.م` : 'شحنة توصيل/تحصيل',
          bostaStatus: `${row.sheetStatus} (0 COD · خصم ${Math.abs(row.sheetNetPayout).toLocaleString()} ج.م)`,
          sheetDate: row.sheetDate || row.sheetDeliveredAt,
          matchedOrder: row.matchedOrder,
          reasonSummary: `فخ تسليم بـ 0 جنيه COD: الشحنة (${prodDescForCod || row.trackingKey}) سُلمت للعميل بـ 0 ج.م تحصيل وبوسطة خصمت عليك ${Math.abs(
            row.sheetNetPayout || row.sheetFeesAmount
          ).toLocaleString()} ج.م شحن${
            baselineMedian > 0 ? ` (متوسط سعر هذا المنتج في شيتاتك ${baselineMedian.toLocaleString()} ج.م!)` : ' — راجع هل استلمت ثمنها كاش أم خُدِع الحساب!'
          }`
        });
      }
    } else if (enableProductPriceAudit) {
      // Radar #5: Product COD Price Anomaly (ON/OFF toggleable, compares with Unified Inventory settings.products and/or CSV median at 15% drop threshold, catches before & after delivery!)
      const isRetRow = isReturnedOrUncollectedStatus(row.sheetStatus);
      const invMatch = prodDescForCod ? matchUnifiedInventoryProduct(prodDescForCod) : null;
      const medianBaseline = prodCodBaseline && prodCodBaseline.sampleCount >= 2 ? prodCodBaseline.medianCod : 0;

      let refPrice = 0;
      let refSourceLabel = '';
      if (productPriceAuditSource === 'inventory_only') {
        if (invMatch) {
          refPrice = invMatch.expectedBundlePrice;
          refSourceLabel = `المخزون الموحد (${invMatch.productName})`;
        }
      } else if (productPriceAuditSource === 'sheet_median') {
        if (medianBaseline > 0) {
          refPrice = medianBaseline;
          refSourceLabel = `متوسط الشيتات (${prodCodBaseline!.sampleCount} شحنة)`;
        }
      } else {
        if (invMatch) {
          refPrice = invMatch.expectedBundlePrice;
          refSourceLabel = `المخزون الموحد (${invMatch.productName})`;
        } else if (medianBaseline > 0) {
          refPrice = medianBaseline;
          refSourceLabel = `متوسط الشيتات (${prodCodBaseline!.sampleCount} شحنة)`;
        }
      }

      if (
        !isRetRow &&
        !isCancelledOrDel &&
        !isRowReplacementOrCrp &&
        !hasOnlineOrFlexCover &&
        row.sheetGrossAmount > 0 &&
        refPrice >= 150 &&
        row.sheetGrossAmount < refPrice * 0.85 &&
        refPrice - row.sheetGrossAmount >= 50
      ) {
        const fKey = `cod_drop_${row.trackingKey}`;
        const existingDown = seenFraudKeys.has(`cod_down_${row.trackingKey}`);
        if (!existingDown && !seenFraudKeys.has(fKey)) {
          seenFraudKeys.add(fKey);
          const dropDiff = Math.round((refPrice - row.sheetGrossAmount) * 100) / 100;
          const dropPct = Math.round(((refPrice - row.sheetGrossAmount) / refPrice) * 100);
          const stageLabel = rowDelivered ? 'بعد التسليم' : 'قبل التحصيل (في التشغيل)';
          internalFraudRaw.push({
            id: fKey,
            fraudType: 'product_price_anomaly',
            severity: dropPct >= 30 || dropDiff >= 300 ? 'critical' : 'high',
            trackingKey: row.trackingKey,
            orderNumber: row.matchedOrder?.orderNumber || row.businessRefKey,
            customerName: row.matchedOrder?.customerName || row.customerName,
            customerPhone: row.phoneRaw,
            brandName: row.brandName,
            storeAmount: refPrice,
            bostaAmount: row.sheetGrossAmount,
            financialRiskAmount: dropDiff,
            storeStatus: refSourceLabel,
            bostaStatus: `COD ${row.sheetGrossAmount.toLocaleString()} ج.م (-${dropPct}% · ${stageLabel})`,
            sheetDate: row.sheetDate || row.sheetDeliveredAt,
            referenceSourceLabel: refSourceLabel,
            priceDropPercent: dropPct,
            matchedOrder: row.matchedOrder,
            reasonSummary: `شذوذ تسعير منتج (-${dropPct}% · ${stageLabel}) لـ "${prodDescForCod}": بوليصة بـ ${row.sheetGrossAmount.toLocaleString()} ج.م أقل بـ ${dropDiff.toLocaleString()} ج.م عن السعر المرجعي (${refPrice.toLocaleString()} ج.م — ${refSourceLabel})`
          });
        }
      }
    }
  });

  // 3. Double-Waybill for Same Business Reference OR Same Phone + Same COD within 3 days
  nonDeletedRowsByRef.forEach((rows, refKey) => {
    if (rows.length < 2) return;
    const fKey = `dblref_${refKey}`;
    if (seenFraudKeys.has(fKey)) return;
    seenFraudKeys.add(fKey);
    const first = rows[0];
    const second = rows[1];
    internalFraudRaw.push({
      id: fKey,
      fraudType: 'double_waybill_same_order',
      severity: 'high',
      trackingKey: first.trackingKey,
      secondaryTrackingKey: second.trackingKey,
      orderNumber: refKey,
      customerName: first.matchedOrder?.customerName || first.customerName,
      customerPhone: first.phoneRaw,
      brandName: first.brandName,
      storeAmount: first.sheetGrossAmount,
      bostaAmount: second.sheetGrossAmount,
      financialRiskAmount: Math.round((first.sheetFeesAmount + first.sheetGrossAmount) * 100) / 100,
      storeStatus: first.sheetStatus,
      bostaStatus: second.sheetStatus,
      sheetDate: first.sheetDate || second.sheetDate,
      matchedOrder: first.matchedOrder,
      reasonSummary: `طلب رقم (${refKey}) خرج ببوليصتين مختلفتين (${first.trackingKey} و ${second.trackingKey}) — تحقق من عدم شحن بضاعة مرتين لنفس العميل`
    });
  });

  nonDeletedRowsByPhone.forEach((rows, phone) => {
    if (rows.length < 2) return;
    for (let i = 0; i < rows.length; i++) {
      for (let j = i + 1; j < rows.length; j++) {
        const a = rows[i];
        const b = rows[j];
        if (Math.abs(a.sheetGrossAmount - b.sheetGrossAmount) > 5) continue;
        const da = a.sheetDate ? new Date(a.sheetDate).getTime() : NaN;
        const db = b.sheetDate ? new Date(b.sheetDate).getTime() : NaN;
        if (!Number.isFinite(da) || !Number.isFinite(db)) continue;
        const daysApart = Math.abs(da - db) / 86400000;
        if (daysApart > 3) continue;
        const pairKey = [a.trackingKey, b.trackingKey].sort().join('|');
        const fKey = `dblphone_${pairKey}`;
        if (seenFraudKeys.has(fKey)) continue;
        seenFraudKeys.add(fKey);
        internalFraudRaw.push({
          id: fKey,
          fraudType: 'double_waybill_same_order',
          severity: 'medium',
          trackingKey: a.trackingKey,
          secondaryTrackingKey: b.trackingKey,
          orderNumber: a.matchedOrder?.orderNumber || a.businessRefKey,
          customerName: a.matchedOrder?.customerName || a.customerName,
          customerPhone: phone,
          brandName: a.brandName,
          storeAmount: a.sheetGrossAmount,
          bostaAmount: b.sheetGrossAmount,
          financialRiskAmount: a.sheetGrossAmount,
          storeStatus: a.sheetStatus,
          bostaStatus: b.sheetStatus,
          sheetDate: a.sheetDate || b.sheetDate,
          matchedOrder: a.matchedOrder,
          reasonSummary: `اشتباه شحن مزدوج لنفس الهاتف (${phone}): بوليصتين بنفس قيمة الـ COD (${a.sheetGrossAmount.toLocaleString()} ج.م) خلال ${Math.round(daysApart * 10) / 10} يوم (${a.trackingKey} و ${b.trackingKey})`
        });
      }
    }
  });

  // Serial Returner & Fraudulent Customer Phone Blacklist
  const customerAggByPhone = new Map<
    string,
    {
      names: Set<string>;
      cities: Set<string>;
      trackingKeys: Set<string>;
      brandNames: Set<string>;
      deliveredCount: number;
      returnedCount: number;
      totalReturnedFees: number;
      totalReturnedCodValue: number;
      lastDate: string;
    }
  >();

  const seenPhoneTracking = new Set<string>();
  const ingestPhoneShipment = (paramsShip: {
    phone: string;
    trackingKey: string;
    name?: string;
    city?: string;
    brand?: string;
    status: string;
    cod: number;
    fees: number;
    date?: string;
  }) => {
    const ph = paramsShip.phone;
    if (!ph || !paramsShip.trackingKey) return;
    const dedupe = `${ph}|${paramsShip.trackingKey}`;
    if (seenPhoneTracking.has(dedupe)) return;
    seenPhoneTracking.add(dedupe);
    const stLow = paramsShip.status.toLowerCase();
    if (stLow.includes('deleted')) return;

    let entry = customerAggByPhone.get(ph);
    if (!entry) {
      entry = {
        names: new Set(),
        cities: new Set(),
        trackingKeys: new Set(),
        brandNames: new Set(),
        deliveredCount: 0,
        returnedCount: 0,
        totalReturnedFees: 0,
        totalReturnedCodValue: 0,
        lastDate: ''
      };
      customerAggByPhone.set(ph, entry);
    }
    if (paramsShip.name) entry.names.add(paramsShip.name);
    if (paramsShip.city) entry.cities.add(paramsShip.city);
    if (paramsShip.brand) entry.brandNames.add(paramsShip.brand);
    entry.trackingKeys.add(paramsShip.trackingKey);
    if (paramsShip.date && paramsShip.date > entry.lastDate) entry.lastDate = paramsShip.date;

    if (isReturnedOrUncollectedStatus(paramsShip.status)) {
      entry.returnedCount += 1;
      entry.totalReturnedFees += Math.abs(paramsShip.fees);
      entry.totalReturnedCodValue += paramsShip.cod;
    } else if (isExplicitDeliveredStatus(paramsShip.status)) {
      entry.deliveredCount += 1;
    }
  };

  sheetRows.forEach(r => {
    if (r.category === 'duplicate') return;
    if (normalizedBrandFilter !== 'all' && normalizeBrandKey(r.brandName) !== normalizedBrandFilter) return;
    ingestPhoneShipment({
      phone: r.phoneRaw,
      trackingKey: r.trackingKey,
      name: r.matchedOrder?.customerName || r.customerName,
      city: r.dropoffCity,
      brand: r.brandName,
      status: r.sheetStatus,
      cod: r.sheetGrossAmount,
      fees: r.sheetFeesAmount,
      date: r.sheetDate || r.sheetDeliveredAt
    });
  });

  if (matchWithStoreOrders) {
    orders.forEach(o => {
      const ph = normalizePhoneKey(o.customerPhone);
      const tk = normalizeTrackingCode(o.waybillNumber || o.bostaTrackingNumber || o.orderNumber || o.id);
      if (!ph || !tk) return;
      if (o.status === 'ملغي' && !o.waybillNumber) return;
      const isRetOrder = ['مرتجع', 'فشل_التوصيل', 'تمت_الاعادة_لشركة_الشحن', 'مرتجع_بعد_الاستلام'].includes(o.status);
      const isDelOrder = isOrderDeliveredStatus(o);
      if (!isRetOrder && !isDelOrder) return;
      ingestPhoneShipment({
        phone: ph,
        trackingKey: tk,
        name: o.customerName,
        city: o.shippingArea,
        status: isRetOrder ? 'Returned' : 'Delivered',
        cod: Number(o.totalPrice) || 0,
        fees: Number(o.shippingFee) || 0,
        date: (o.date || '').slice(0, 10)
      });
    });
  }

  const customerRiskAlerts: CustomerRiskAlert[] = [];
  customerAggByPhone.forEach((agg, phone) => {
    if (agg.returnedCount < 2) return;
    const total = agg.trackingKeys.size;
    const rate = total > 0 ? Math.round((agg.returnedCount / total) * 100) : 100;
    const riskLevel: CustomerRiskAlert['riskLevel'] =
      agg.returnedCount >= 3 || (agg.returnedCount >= 2 && agg.deliveredCount === 0)
        ? 'critical'
        : rate >= 60
        ? 'high'
        : 'medium';
    customerRiskAlerts.push({
      id: `crisk_${phone}`,
      phone,
      customerNames: Array.from(agg.names),
      cities: Array.from(agg.cities),
      totalOrders: total,
      deliveredCount: agg.deliveredCount,
      returnedCount: agg.returnedCount,
      returnRatePercent: rate,
      totalReturnedFees: Math.round(agg.totalReturnedFees * 100) / 100,
      totalReturnedCodValue: Math.round(agg.totalReturnedCodValue * 100) / 100,
      lastOrderDate: agg.lastDate || undefined,
      sampleTrackingKeys: Array.from(agg.trackingKeys).slice(0, 6),
      riskLevel,
      reasonSummary: `سجّل ${agg.returnedCount} مرتجع من أصل ${total} طلب (نسبة رفض ${rate}%)${
        agg.names.size > 1 ? ` · استخدم ${agg.names.size} أسماء مختلفة على نفس الرقم` : ''
      }`
    });
  });
  customerRiskAlerts.sort((a, b) => b.returnedCount - a.returnedCount || b.returnRatePercent - a.returnRatePercent);

  // Radar #6: Exchange Shipments & Partial Delivery (PICK_AND_CHOOSE) Audit
  const exchangeAuditsRaw: ExchangeAuditAlert[] = [];
  const seenExchangeKeys = new Set<string>();
  const sheetRowByKeyForExch = new Map<string, SheetAuditRow>();
  sheetRows.forEach(sr => {
    if (sr.trackingKey && !sheetRowByKeyForExch.has(sr.trackingKey)) {
      sheetRowByKeyForExch.set(sr.trackingKey, sr);
    }
  });

  const evaluateExchangeOrPickOrder = (params: {
    tKey: string;
    effectiveType: string;
    st: string;
    pkgSize: string;
    pkgDesc: string;
    dropoffCity: string;
    brandName: string;
    customerName: string;
    phoneRaw: string;
    cashoutId?: string;
    shippingFees: number;
    cashCyclesCod: number;
    sheetDate?: string;
    op?: typeof bostaOpMetaByKey extends Map<string, infer V> ? V : never;
    idPrefix: string;
  }): ExchangeAuditAlert => {
    const {
      tKey,
      effectiveType,
      st,
      pkgSize,
      pkgDesc,
      dropoffCity,
      brandName,
      customerName,
      phoneRaw,
      cashoutId,
      shippingFees,
      cashCyclesCod,
      sheetDate,
      op,
      idPrefix
    } = params;

    const isPickAndChoose = isPickAndChooseShipmentType(effectiveType, op?.oldType, op?.sheetType);

    const zoneId = resolveBostaZoneId(dropoffCity);
    const sizeId = resolveBostaPackageSizeId(pkgSize);
    const expectedExch =
      zoneId && activeRateMatrix[zoneId]?.[sizeId]?.exchange !== undefined
        ? activeRateMatrix[zoneId][sizeId].exchange
        : undefined;
    const feeOver =
      shippingFees > 0 && expectedExch !== undefined && shippingFees > expectedExch + 1
        ? Math.round((shippingFees - expectedExch) * 1.14 * 100) / 100
        : 0;

    const effectiveStatusText = (op?.deliveryState || st || '').trim();
    const opStateLow = effectiveStatusText.toLowerCase();
    const isExchangedAndReturned = isExchangedAndReturnedStatusText(effectiveStatusText);
    const isReturnedToOrigin =
      isExchangedAndReturned ||
      opStateLow.includes('returned to business') ||
      opStateLow.includes('returned to origin') ||
      opStateLow === 'returned';
    const isCancelledOrDeleted = opStateLow.includes('deleted') || opStateLow.includes('canceled');

    const matchedSheet = sheetRowByKeyForExch.get(tKey);
    const storeTotal = matchedSheet?.matchedOrder ? Number(matchedSheet.matchedOrder.totalPrice) || 0 : 0;
    const expectedFullCod = Math.max(storeTotal, op?.codAmount || 0);
    const collectedCod = cashCyclesCod > 0 ? cashCyclesCod : op?.codAmount || 0;
    const returnAttempts = op?.returnAttemptsCount || 0;

    let flag: ExchangeAuditAlert['oldItemStatusFlag'] = 'exchange_ok';
    const reasons: string[] = [];

    if (feeOver > 0) {
      flag = 'fee_overcharge';
      reasons.push(
        `شحن ${isPickAndChoose ? 'التسليم الجزئي' : 'التبديل'} ${shippingFees} ج.م أعلى من تعريفة الخطة (${expectedExch} ج.م، فرق +${feeOver} ج.م بالضريبة)`
      );
    }

    if (isPickAndChoose) {
      const hasPartialDeliveredState = opStateLow.includes('partial');
      const hasReducedCodCollection =
        cashCyclesCod > 0 &&
        expectedFullCod > 0 &&
        cashCyclesCod < expectedFullCod - Math.max(20, toleranceEgp);
      const hasPartialReturnSignal =
        returnAttempts > 0 ||
        hasPartialDeliveredState ||
        isReturnedToOrigin ||
        opStateLow.includes('returning') ||
        opStateLow.includes('rto') ||
        hasReducedCodCollection;

      if (!isCancelledOrDeleted) {
        if (!hasPartialReturnSignal && (isExplicitDeliveredStatus(effectiveStatusText) || opStateLow.includes('deliver'))) {
          // Customer accepted and paid for ALL items (0 return attempts, full COD, Delivered state)!
          reasons.push(
            `شحنة تسليم جزئي (PICK_AND_CHOOSE): الحالة (${effectiveStatusText}) · محاولات الإرجاع (${returnAttempts})${
              collectedCod > 0 ? ` · تحصيل كامل المبلغ (${collectedCod.toLocaleString()} ج.م)` : ''
            } ← العميل استلم جميع الأصناف ولم يرتجع شيء لمخزنك ✅${
              expectedExch && feeOver === 0 ? ` (تعريفة ${expectedExch} ج.م مطابقة)` : ''
            }`
          );
        } else if (hasPartialReturnSignal && isReturnedToOrigin && op?.forwardAttemptsCount === 0 && collectedCod === 0) {
          const excAr = op.exceptionReason
            ? translateBostaExceptionReason(op.exceptionReason) || op.exceptionReason
            : 'خارج نطاق التغطية';
          reasons.push(
            `شحنة توصيل جزئي (PICK_AND_CHOOSE) عادت مرتجع كامل (${effectiveStatusText}) بـ 0 محاولة تسليم للعميل (${excAr}) — استلمت المرتجع بمخزنك وخُصم ${shippingFees} ج.م شحن دون أي محاولة توصيل!`
          );
        } else if (hasPartialReturnSignal && isReturnedToOrigin) {
          reasons.push(
            `شحنة جزئي (PICK_AND_CHOOSE): رجع الصنف المرفوض لمخزنك (${effectiveStatusText} · محاولات الإرجاع: ${Math.max(1, returnAttempts)}${
              op?.deliveredAt ? ` بتاريخ ${op.deliveredAt}` : ''
            }) ✅`
          );
        } else if (
          hasPartialReturnSignal &&
          (opStateLow.includes('deliver') ||
            opStateLow.includes('returning') ||
            opStateLow.includes('hold') ||
            opStateLow.includes('exception') ||
            hasPartialDeliveredState)
        ) {
          if (flag === 'exchange_ok') flag = 'old_item_unreturned';
          const proofTxt = hasReducedCodCollection
            ? `تحصيل جزئي (${cashCyclesCod.toLocaleString()} من ${expectedFullCod.toLocaleString()} ج.م)`
            : `محاولات الإرجاع: ${returnAttempts}`;
          reasons.push(
            `شحنة جزئي (PICK_AND_CHOOSE): يوجد ارتجاع جزئي (${proofTxt}) وحالة Deliveries (${effectiveStatusText}) لم تصل بعد لـ Returned to origin — راجع استلام الصنف المرفوض!`
          );
        } else {
          reasons.push(`شحنة تسليم جزئي (PICK_AND_CHOOSE) حالتها: ${effectiveStatusText || '-'}`);
        }
      } else {
        reasons.push(`شحنة تسليم جزئي ملغاة (${effectiveStatusText})`);
      }
    } else {
      const isOldItemStuck =
        !isReturnedToOrigin &&
        !isCancelledOrDeleted &&
        (isExplicitDeliveredStatus(effectiveStatusText) ||
          opStateLow.includes('returning') ||
          opStateLow.includes('hold') ||
          opStateLow.includes('exception'));

      if (isOldItemStuck) {
        if (flag === 'exchange_ok') flag = 'old_item_unreturned';
        reasons.push(
          `بوليصة التبديل حالتها (${effectiveStatusText}) — تأكد من عودة الطرد القديم المستبدل لمخزنك`
        );
      }
      if (reasons.length === 0) {
        if (isExchangedAndReturned) {
          reasons.push(
            `تم الاستبدال مع العميل واستلام الطرد القديم المرتجع لمخزنك بتأكيد بوسطة (${effectiveStatusText}${
              returnAttempts > 0 ? ` · محاولات الإرجاع: ${returnAttempts}` : ''
            })${expectedExch && feeOver === 0 ? ` · تعريفة ${expectedExch} ج.م مطابقة` : ''} ✅`
          );
        } else {
          reasons.push(
            `تبديل مطابق لتعريفة الخطة${expectedExch ? ` (${expectedExch} ج.م)` : ''} وحالته: ${effectiveStatusText || '-'}`
          );
        }
      }
    }

    return {
      id: `${idPrefix}_${tKey}`,
      trackingKey: tKey,
      customerName,
      customerPhone: phoneRaw,
      brandName,
      dropoffCity,
      packageDescription: pkgDesc || undefined,
      orderType: effectiveType,
      sheetStatus: effectiveStatusText,
      shippingFees,
      expectedExchangeFee: expectedExch,
      feeOvercharge: feeOver,
      oldItemStatusFlag: flag,
      isPickAndChoose,
      returnAttemptsCount: op ? returnAttempts : undefined,
      collectedCod: collectedCod > 0 ? collectedCod : undefined,
      expectedFullCod: expectedFullCod > 0 ? expectedFullCod : undefined,
      sheetDate,
      cashoutId: cashoutId || undefined,
      reasonSummary: reasons.join(' · ')
    };
  };

  cashCycleFiles.forEach(file => {
    file.rows.forEach(entry => {
      const raw = entry.raw;
      const tKey = normalizeTrackingCode(pickCell(raw, mapping.trackingCol, ['order id', 'tracking number', 'tracking']));
      if (!tKey || seenExchangeKeys.has(tKey)) return;
      const { primaryType: ccType, oldType: ccOldType } = pickShipmentTypeCells(raw);
      const op = bostaOpMetaByKey.get(tKey);
      const matchedSheet = sheetRowByKeyForExch.get(tKey);
      const effectiveType = resolveEffectiveShipmentType(
        ccType,
        ccOldType,
        op?.sheetType,
        op?.oldType,
        matchedSheet?.matchedOrder,
        matchedSheet?.sheetType
      );
      if (
        !isExchangeShipmentType(
          effectiveType,
          ccType,
          ccOldType,
          op?.sheetType,
          op?.oldType,
          matchedSheet?.isExchangeShipment ? 'EXCHANGE' : '',
          matchedSheet?.matchedOrder?.shipmentType,
          matchedSheet?.matchedOrder?.orderType,
          matchedSheet?.matchedOrder?.bostaDeliveryType
        )
      ) {
        return;
      }
      seenExchangeKeys.add(tKey);

      const st = String(pickCell(raw, mapping.statusCol, ['order status', 'status']) || op?.deliveryState || '').trim();
      const pkgSize = String(pickCell(raw, undefined, ['package size']) || '').trim();
      const pkgDesc = String(pickCell(raw, undefined, ['package description', 'description']) || op?.packageDescription || '').trim();
      const dropoffCity = String(pickCell(raw, undefined, ['dropoff city', 'drop off city']) || op?.dropoffCity || '').trim();
      const brandName = String(pickCell(raw, undefined, ['business name', 'brand name']) || op?.brandName || '').trim();
      const customerName = String(pickCell(raw, undefined, ['customer name', 'consignee name']) || op?.customerName || '').trim();
      const phoneRaw = normalizePhoneKey(pickCell(raw, mapping.phoneCol, ['customer phone', 'consignee phone', 'phone']) || op?.phoneRaw);
      const cashoutId = normalizeTrackingCode(pickCell(raw, mapping.cashoutIdCol, ['cash-out id', 'cashout id']));
      const shippingFees = Math.abs(parseNumericCell(pickCell(raw, undefined, ['shipping fees'])));
      const cashCyclesCod = Math.abs(parseNumericCell(pickCell(raw, mapping.grossAmountCol, ['cod', 'cod amount'])));
      const sheetDate = formatSheetDateCell(pickCell(raw, mapping.dateCol, ['paid at', 'completed at', 'delivered at', 'date']));

      exchangeAuditsRaw.push(
        evaluateExchangeOrPickOrder({
          tKey,
          effectiveType: effectiveType || 'EXCHANGE',
          st,
          pkgSize,
          pkgDesc,
          dropoffCity,
          brandName,
          customerName,
          phoneRaw,
          cashoutId,
          shippingFees,
          cashCyclesCod,
          sheetDate,
          op,
          idPrefix: 'exch'
        })
      );
    });
  });

  bostaOpMetaByKey.forEach(op => {
    if (seenExchangeKeys.has(op.trackingKey)) return;
    const matchedSheet = sheetRowByKeyForExch.get(op.trackingKey);
    const effectiveOpType = resolveEffectiveShipmentType(
      op.sheetType,
      op.oldType,
      matchedSheet?.sheetType,
      matchedSheet?.oldType,
      matchedSheet?.matchedOrder
    );
    if (!isExchangeShipmentType(effectiveOpType, op.sheetType, op.oldType)) return;
    seenExchangeKeys.add(op.trackingKey);

    exchangeAuditsRaw.push(
      evaluateExchangeOrPickOrder({
        tKey: op.trackingKey,
        effectiveType: effectiveOpType || 'EXCHANGE',
        st: op.deliveryState,
        pkgSize: '',
        pkgDesc: op.packageDescription,
        dropoffCity: op.dropoffCity,
        brandName: op.brandName,
        customerName: op.customerName,
        phoneRaw: op.phoneRaw,
        shippingFees: matchedSheet?.sheetFeesAmount || 0,
        cashCyclesCod: matchedSheet?.sheetGrossAmount || 0,
        sheetDate: op.deliveredAt || op.updatedAt || op.pickedUpDate,
        op,
        idPrefix: 'exch_op'
      })
    );
  });

  // Also capture any Exchange rows resolved via warehouse_orders, refKey, or linked store Order (even when Bosta Cash Cycles labeled Type = SEND)
  sheetRows.forEach(row => {
    if (row.category === 'duplicate') return;
    if (!row.trackingKey || seenExchangeKeys.has(row.trackingKey)) return;
    if (
      !row.isExchangeShipment &&
      !isExchangeShipmentType(
        row.sheetType,
        row.oldType,
        row.matchedOrder?.shipmentType,
        row.matchedOrder?.orderType,
        row.matchedOrder?.bostaDeliveryType
      )
    ) {
      return;
    }
    seenExchangeKeys.add(row.trackingKey);
    const op =
      bostaOpMetaByKey.get(row.trackingKey) ||
      (row.businessRefKey ? bostaOpMetaByRef.get(row.businessRefKey) : undefined);
    const effectiveType = resolveEffectiveShipmentType(
      row.sheetType,
      row.oldType,
      op?.sheetType,
      op?.oldType,
      row.matchedOrder,
      'EXCHANGE'
    );
    exchangeAuditsRaw.push(
      evaluateExchangeOrPickOrder({
        tKey: row.trackingKey,
        effectiveType: effectiveType || 'EXCHANGE',
        st: row.sheetStatus,
        pkgSize: '',
        pkgDesc: row.packageDescription || op?.packageDescription || '',
        dropoffCity: row.dropoffCity || op?.dropoffCity || '',
        brandName: row.brandName || op?.brandName || '',
        customerName: row.customerName || row.matchedOrder?.customerName || op?.customerName || '',
        phoneRaw: row.phoneRaw || row.matchedOrder?.customerPhone || op?.phoneRaw || '',
        cashoutId: row.sheetCashoutId,
        shippingFees: row.feeBreakdown?.shippingFees || row.sheetFeesAmount || 0,
        cashCyclesCod: row.sheetGrossAmount || 0,
        sheetDate: row.sheetDate || row.sheetDeliveredAt || op?.deliveredAt || op?.updatedAt,
        op,
        idPrefix: 'exch_row'
      })
    );
  });

  // Also catch Split Send + Separate Customer Return Pickup (CRP) on same phone within 7 days instead of single Exchange fee
  const crpAndSendByPhone = new Map<string, SheetAuditRow[]>();
  sheetRows.forEach(r => {
    if (!r.phoneRaw || r.sheetStatus.toLowerCase().includes('deleted')) return;
    const arr = crpAndSendByPhone.get(r.phoneRaw) || [];
    arr.push(r);
    crpAndSendByPhone.set(r.phoneRaw, arr);
  });
  crpAndSendByPhone.forEach((rows, ph) => {
    const sends = rows.filter(
      r =>
        !r.isCustomerReturnPickup &&
        !r.isExchangeShipment &&
        /send|توصيل|deliver/i.test(r.sheetType || 'SEND') &&
        !isCustomerReturnPickupShipmentType(r.sheetType, r.oldType)
    );
    const crps = rows.filter(
      r => r.isCustomerReturnPickup || isCustomerReturnPickupShipmentType(r.sheetType, r.oldType)
    );
    if (sends.length === 0 || crps.length === 0) return;
    const s = sends[0];
    const c = crps[0];
    if (seenExchangeKeys.has(`split_${ph}`)) return;
    seenExchangeKeys.add(`split_${ph}`);
    const estCombinedFees = Math.round((s.sheetFeesAmount + c.sheetFeesAmount) * 100) / 100;
    exchangeAuditsRaw.push({
      id: `exch_split_${s.trackingKey}_${c.trackingKey}`,
      trackingKey: s.trackingKey,
      secondaryTrackingKey: c.trackingKey,
      customerName: s.customerName || c.customerName,
      customerPhone: ph,
      brandName: s.brandName || c.brandName,
      dropoffCity: s.dropoffCity || c.dropoffCity,
      packageDescription: s.packageDescription || c.packageDescription,
      orderType: 'SEND + CRP (استبدال منفصل)',
      sheetStatus: `${s.sheetStatus} / ${c.sheetStatus}`,
      shippingFees: estCombinedFees,
      feeOvercharge: Math.round(Math.max(0, estCombinedFees - 120) * 100) / 100,
      oldItemStatusFlag: 'split_send_and_crp',
      sheetDate: s.sheetDate || c.sheetDate,
      reasonSummary: `تم عمل بوليصة إرسال (${s.trackingKey}) وبوليصة استرجاع منفصلة (${c.trackingKey}) لنفس الهاتف (${ph}) بإجمالي رسوم ${estCombinedFees.toLocaleString()} ج.م بدلاً من أوردرات تبديل (Exchange) موحدة الأرخص!`
    });
  });

  const missingCompensations = filterByBrand(missingCompensationsRaw);
  const feeAnomalies = filterByBrand(feeAnomaliesRaw).sort((a, b) => b.sheetFeesAmount - a.sheetFeesAmount);
  const stuckReturns = filterByBrand(stuckReturnsRaw).sort((a, b) => b.daysOverdue - a.daysOverdue);
  const onlineAndFlexAlerts = filterByBrand(onlineFlexRaw);
  const zeroAttemptReturns = filterByBrand(zeroAttemptRaw);
  const internalFraudAlerts = filterByBrand(internalFraudRaw);
  const exchangeAudits = filterByBrand(exchangeAuditsRaw);

  // --- Cross-Match Bosta Credits Vouchers (Customer Care Vouchers) against Fee Anomalies & Deliveries Export ---
  // Pass 1: Match by explicit or manually-bound trackingNumber on the Bosta Credit row
  const positiveCreditVouchers = creditEntries.filter(c => c.amount > 0);
  positiveCreditVouchers.forEach(cr => {
    if (!cr.trackingNumber) return;
    const targetAnomaly = feeAnomalies.find(
      a => !a.compensatedInCredits && a.trackingKey === cr.trackingNumber
    );
    if (targetAnomaly) {
      targetAnomaly.compensatedInCredits = true;
      targetAnomaly.compensatedVia = 'bosta_credits';
      targetAnomaly.creditVoucherTxId = cr.transactionId;
      targetAnomaly.creditVoucherAmount = cr.amount;
      targetAnomaly.creditVoucherDate = cr.date;
      targetAnomaly.creditMatchType = 'tracking_number';
      targetAnomaly.netUncompensatedOvercharge = Math.max(
        0,
        Math.round((targetAnomaly.overchargeEstimate - cr.amount) * 100) / 100
      );
      cr.matchStatus = 'matched_by_tracking';
      cr.matchedAnomalyTrackingKey = targetAnomaly.trackingKey;
      cr.matchedAnomalyCustomerName = targetAnomaly.customerName;
      cr.matchedAnomalyProduct = targetAnomaly.packageDescription;
      cr.matchedAnomalyZone = targetAnomaly.zoneLabelAr || targetAnomaly.dropoffCity;
      cr.matchedAnomalySize = targetAnomaly.packageSize;
      return;
    }

    // Check if the trackingNumber appears in Cash Cycles (even without anomaly) or in Deliveries Export (earlier Cash Cycle!)
    const opMatch = bostaOpMetaByKey.get(cr.trackingNumber);
    const rowMatch = sheetRows.find(r => r.trackingKey === cr.trackingNumber);
    if (opMatch || rowMatch) {
      cr.matchStatus = 'matched_in_deliveries_earlier_cycle';
      cr.matchedAnomalyTrackingKey = cr.trackingNumber;
      cr.matchedAnomalyCustomerName = rowMatch?.customerName || opMatch?.customerName || cr.matchedAnomalyCustomerName;
      cr.matchedAnomalyProduct = rowMatch?.packageDescription || opMatch?.packageDescription || cr.matchedAnomalyProduct;
      cr.matchedAnomalyZone = rowMatch?.dropoffCity || opMatch?.dropoffCity || cr.matchedAnomalyZone;
      cr.matchedAnomalyDate =
        rowMatch?.sheetDeliveredAt ||
        rowMatch?.sheetDate ||
        opMatch?.deliveredAt ||
        opMatch?.updatedAt ||
        opMatch?.pickedUpDate;
      cr.matchedAnomalyState = rowMatch?.sheetStatus || opMatch?.deliveryState;
    }
  });

  // Pass 2: Match blank-tracking Customer Care Vouchers by exact tax-inclusive amount fingerprint
  // Only pin a 1-to-1 tracking key when unambiguous (1 voucher + 1 anomaly at that amount);
  // when multiple identical-amount vouchers have blank CSV tracking_numbers, cover the anomalies pool
  // financially without guessing which transaction_id belongs to which tracking number!
  const remainingVouchers = positiveCreditVouchers.filter(
    cr =>
      cr.matchStatus !== 'matched_by_tracking' &&
      cr.matchStatus !== 'matched_in_deliveries_earlier_cycle'
  );
  const vouchersByAmtBucket = new Map<number, BostaCreditEntry[]>();
  remainingVouchers.forEach(cr => {
    const bucket = Math.round(cr.amount * 100);
    const list = vouchersByAmtBucket.get(bucket) || [];
    list.push(cr);
    vouchersByAmtBucket.set(bucket, list);
  });

  vouchersByAmtBucket.forEach(groupVouchers => {
    const sampleAmt = groupVouchers[0].amount;
    const rateAnoms = feeAnomalies.filter(
      a =>
        !a.compensatedInCredits &&
        a.isRateOrSizeOvercharge &&
        (Math.abs(a.overchargeEstimate - sampleAmt) <= 0.5 ||
          (typeof a.rateAndSizeOverchargeWithVat === 'number' &&
            Math.abs(a.rateAndSizeOverchargeWithVat - sampleAmt) <= 0.5))
    );
    const fallbackAnoms =
      rateAnoms.length > 0
        ? rateAnoms
        : feeAnomalies.filter(
            a => !a.compensatedInCredits && Math.abs(a.overchargeEstimate - sampleAmt) <= 0.5
          );

    if (groupVouchers.length === 1 && fallbackAnoms.length === 1) {
      const cr = groupVouchers[0];
      const candidateAnomaly = fallbackAnoms[0];
      candidateAnomaly.compensatedInCredits = true;
      candidateAnomaly.compensatedVia = 'bosta_credits';
      candidateAnomaly.creditVoucherTxId = cr.transactionId;
      candidateAnomaly.creditVoucherAmount = cr.amount;
      candidateAnomaly.creditVoucherDate = cr.date;
      candidateAnomaly.creditMatchType = 'amount_fingerprint';
      candidateAnomaly.netUncompensatedOvercharge = Math.max(
        0,
        Math.round((candidateAnomaly.overchargeEstimate - cr.amount) * 100) / 100
      );
      cr.matchStatus = 'matched_by_fingerprint';
      cr.matchedAnomalyTrackingKey = candidateAnomaly.trackingKey;
      cr.matchedAnomalyCustomerName = candidateAnomaly.customerName;
      cr.matchedAnomalyProduct = candidateAnomaly.packageDescription;
      cr.matchedAnomalyZone = candidateAnomaly.zoneLabelAr || candidateAnomaly.dropoffCity;
      cr.matchedAnomalySize = candidateAnomaly.packageSize;
      return;
    }

    if (fallbackAnoms.length > 0) {
      // Financially mark up to groupVouchers.length anomalies as covered by the Credits pool
      // so user does not double-claim them, while keeping Credit rows honest as ambiguous until bound/pasted.
      const coveredCount = Math.min(groupVouchers.length, fallbackAnoms.length);
      const candidateKeys = fallbackAnoms.slice(0, coveredCount).map(a => a.trackingKey);
      for (let i = 0; i < coveredCount; i++) {
        const a = fallbackAnoms[i];
        a.compensatedInCredits = true;
        a.compensatedVia = 'bosta_credits';
        a.creditVoucherTxId = `مجموعة قسائم (${sampleAmt.toFixed(2)})`;
        a.creditVoucherAmount = sampleAmt;
        a.creditVoucherDate = groupVouchers[0].date;
        a.creditMatchType = 'amount_fingerprint';
        a.netUncompensatedOvercharge = Math.max(
          0,
          Math.round((a.overchargeEstimate - sampleAmt) * 100) / 100
        );
      }
      groupVouchers.forEach(cr => {
        cr.matchStatus = 'ambiguous_pool_needs_binding';
        cr.candidateTrackingKeys = candidateKeys;
      });
    } else {
      groupVouchers.forEach(cr => {
        cr.matchStatus = 'surplus_unmatched_voucher';
      });
    }
  });

  // Pass 3: Cross-check uncompensated FeeAnomalies against Cash Wallet Compensations & Compensations CSV so no fee anomaly is double-claimed
  feeAnomalies.forEach(a => {
    if (a.compensatedInCredits) return;
    const compDirect = rawCompensations.find(
      c => c.orderId === a.trackingKey || (c.orderReference && c.orderReference === a.trackingKey)
    );
    if (compDirect && Math.abs(compDirect.compensationAmount - a.overchargeEstimate) <= 2) {
      a.compensatedInCredits = true;
      a.compensatedVia = 'compensations_sheet';
      a.creditVoucherTxId = compDirect.compensationId;
      a.creditVoucherAmount = compDirect.compensationAmount;
      a.creditVoucherDate = compDirect.compensationDate;
      a.netUncompensatedOvercharge = Math.max(
        0,
        Math.round((a.overchargeEstimate - compDirect.compensationAmount) * 100) / 100
      );
      return;
    }
    const walletCompMatch = walletCompensations.find(
      w =>
        w.auditStatus === 'undocumented_in_comp_sheet' &&
        (Math.abs(w.amount - a.overchargeEstimate) <= 0.5 ||
          (typeof a.rateAndSizeOverchargeWithVat === 'number' &&
            Math.abs(w.amount - a.rateAndSizeOverchargeWithVat) <= 0.5))
    );
    if (walletCompMatch && a.sheetCashoutId && walletCompMatch.cashoutId === a.sheetCashoutId) {
      a.compensatedInCredits = true;
      a.compensatedVia = 'cash_wallet';
      a.creditVoucherTxId = walletCompMatch.transactionId;
      a.creditVoucherAmount = walletCompMatch.amount;
      a.creditVoucherDate = walletCompMatch.date;
      a.creditMatchType = 'amount_fingerprint';
      a.netUncompensatedOvercharge = Math.max(
        0,
        Math.round((a.overchargeEstimate - walletCompMatch.amount) * 100) / 100
      );
    }
  });

  const matchedVouchers = positiveCreditVouchers.filter(
    c => c.matchStatus === 'matched_by_tracking' || c.matchStatus === 'matched_by_fingerprint'
  );
  const earlierCycleMatchedVouchers = positiveCreditVouchers.filter(
    c => c.matchStatus === 'matched_in_deliveries_earlier_cycle'
  );
  const surplusVouchers = positiveCreditVouchers.filter(
    c =>
      c.matchStatus === 'surplus_unmatched_voucher' ||
      c.matchStatus === 'ambiguous_pool_needs_binding'
  );
  const uncompensatedRateSizeAnomalies = feeAnomalies.filter(
    a => a.isRateOrSizeOvercharge && !a.compensatedInCredits
  );
  let creditsUsedInCashCycles = 0;
  cashCycleFiles.forEach(file => {
    file.rows.forEach(entry => {
      const bCr = pickBostaCreditsCell(entry.raw);
      if (bCr > 0) creditsUsedInCashCycles += bCr;
    });
  });

  const bostaCreditsSummary: BostaCreditsAuditSummary = {
    hasCreditsSheet: creditsFiles.length > 0,
    currentCreditsBalance,
    totalAddedCredits: Math.round(totalAddedCredits * 100) / 100,
    totalSpentCredits: Math.round(totalSpentCredits * 100) / 100,
    voucherCreditsAmount: Math.round(voucherCreditsAmount * 100) / 100,
    packagingPaymentsAmount: Math.round(packagingPaymentsAmount * 100) / 100,
    walletIntegrityStatus: creditsIntegrityStatus,
    matchedVoucherCount: matchedVouchers.length,
    matchedVoucherAmount:
      Math.round(matchedVouchers.reduce((s, c) => s + c.amount, 0) * 100) / 100,
    earlierCycleMatchedCount: earlierCycleMatchedVouchers.length,
    earlierCycleMatchedAmount:
      Math.round(earlierCycleMatchedVouchers.reduce((s, c) => s + c.amount, 0) * 100) / 100,
    surplusUnmatchedVoucherCount: surplusVouchers.length,
    surplusUnmatchedVoucherAmount:
      Math.round(surplusVouchers.reduce((s, c) => s + c.amount, 0) * 100) / 100,
    uncompensatedRateSizeAnomaliesCount: uncompensatedRateSizeAnomalies.length,
    uncompensatedRateSizeAnomaliesAmount:
      Math.round(
        uncompensatedRateSizeAnomalies.reduce((s, a) => s + a.netUncompensatedOvercharge, 0) * 100
      ) / 100,
    creditsUsedInCashCycles: Math.round(creditsUsedInCashCycles * 100) / 100,
    entries: creditEntries
  };

  // Payout SLA Lag Summary (#7: Delayed Paid + Unpaid Overdue + Skipped Out-of-Order Cashouts)
  const slaThresholdDays = Math.max(graceDaysForInTransit, 7);
  const lagRowsWithDays = filteredSheetRows.filter(
    r =>
      r.category !== 'duplicate' &&
      r.sheetNetPayout > 0 &&
      typeof r.payoutLagDays === 'number' &&
      Boolean(r.sheetPaidAt)
  );
  const delayedPaidRows: PayoutSlaEntry[] = lagRowsWithDays
    .filter(r => (r.payoutLagDays as number) > slaThresholdDays)
    .map(r => ({
      trackingKey: r.trackingKey,
      customerName: r.matchedOrder?.customerName || r.customerName,
      cashoutId: r.sheetCashoutId,
      confirmedDate: r.sheetDeliveredAt || '-',
      paidDate: r.sheetPaidAt || '-',
      lagDays: r.payoutLagDays as number,
      netAmount: r.sheetNetPayout,
      statusFlag: 'paid_delayed'
    }));

  const maxPaidConfirmedMs = lagRowsWithDays.reduce((maxMs, r) => {
    const dt = r.sheetDeliveredAt && /^\d{4}-\d{2}-\d{2}$/.test(r.sheetDeliveredAt)
      ? Date.parse(`${r.sheetDeliveredAt}T00:00:00Z`)
      : NaN;
    return Number.isFinite(dt) && dt > maxMs ? dt : maxMs;
  }, 0);
  const maxPaidAtMs = lagRowsWithDays.reduce((maxMs, r) => {
    const dt = r.sheetPaidAt && /^\d{4}-\d{2}-\d{2}$/.test(r.sheetPaidAt)
      ? Date.parse(`${r.sheetPaidAt}T00:00:00Z`)
      : NaN;
    return Number.isFinite(dt) && dt > maxMs ? dt : maxMs;
  }, 0);
  const slaRefMs = Math.max(nowMs, maxPaidAtMs);

  let unpaidOverdueCount = 0;
  let skippedOutOfOrderCount = 0;
  const unpaidSlaRows: PayoutSlaEntry[] = [];
  collectedUntransferred.forEach(r => {
    const confStr = r.sheetDeliveredAt || r.sheetDate || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(confStr) || r.sheetNetPayout <= 0) return;
    const confMs = Date.parse(`${confStr}T00:00:00Z`);
    if (!Number.isFinite(confMs)) return;
    const lagDays = Math.max(0, Math.round((slaRefMs - confMs) / 86400000));
    const isSkipped = maxPaidConfirmedMs > 0 && confMs < maxPaidConfirmedMs;
    const isOverdue = lagDays > slaThresholdDays;
    if (isSkipped || isOverdue) {
      if (isSkipped) skippedOutOfOrderCount += 1;
      else unpaidOverdueCount += 1;
      unpaidSlaRows.push({
        trackingKey: r.trackingKey,
        customerName: r.matchedOrder?.customerName || r.customerName,
        cashoutId: r.sheetCashoutId || 'لم ينزل Cash-out',
        confirmedDate: confStr,
        paidDate: isSkipped ? 'تخطاه التحويل (شحنات أحدث اتدفعت)' : 'لم يُحوّل بعد',
        lagDays,
        netAmount: r.sheetNetPayout,
        statusFlag: isSkipped ? 'skipped_out_of_order' : 'unpaid_overdue'
      });
    }
  });

  const allDelayedSlaRows = [...delayedPaidRows, ...unpaidSlaRows].sort((a, b) => b.lagDays - a.lagDays);

  const avgPayoutLagDays =
    lagRowsWithDays.length > 0
      ? Math.round(
          (lagRowsWithDays.reduce((s, r) => s + (r.payoutLagDays as number), 0) /
            lagRowsWithDays.length) *
            10
        ) / 10
      : 0;
  const maxPayoutLagDays =
    lagRowsWithDays.length > 0
      ? Math.max(...lagRowsWithDays.map(r => r.payoutLagDays as number))
      : 0;

  const payoutSlaSummary: PayoutSlaSummary = {
    hasPaidAtData: lagRowsWithDays.length > 0 || unpaidSlaRows.length > 0,
    evaluatedCount: lagRowsWithDays.length,
    avgLagDays: avgPayoutLagDays,
    maxLagDays: Math.max(maxPayoutLagDays, ...unpaidSlaRows.map(u => u.lagDays), 0),
    slaThresholdDays,
    delayedCount: allDelayedSlaRows.length,
    unpaidOverdueCount,
    skippedOutOfOrderCount,
    delayedAmount: Math.round(allDelayedSlaRows.reduce((s, r) => s + r.netAmount, 0) * 100) / 100,
    delayedRows: allDelayedSlaRows
  };

  let returnedInsuranceCount = 0;
  let returnedInsuranceWithVat = 0;
  let returnedOpeningCount = 0;
  let returnedOpeningWithVat = 0;
  let returnedConfirmedToWarehouseCount = 0;
  let returnedNotInWarehouseCount = 0;
  let returnedStockNotRestoredCount = 0;
  notCollectedCustomer.forEach(r => {
    const ins = r.feeBreakdown?.insuranceFees || 0;
    const opn = r.feeBreakdown?.openingPackageFees || 0;
    if (ins > 0) {
      returnedInsuranceCount += 1;
      returnedInsuranceWithVat += Math.round(ins * 1.14 * 100) / 100;
    }
    if (opn > 0) {
      returnedOpeningCount += 1;
      returnedOpeningWithVat += Math.round(opn * 1.14 * 100) / 100;
    }
    if (r.warehouseReturnStatus === 'returned_to_merchant_confirmed') {
      returnedConfirmedToWarehouseCount += 1;
    } else if (r.warehouseReturnStatus === 'returned_stock_not_restored') {
      returnedStockNotRestoredCount += 1;
    } else if (
      r.warehouseReturnStatus === 'still_at_bosta_hub' ||
      r.warehouseReturnStatus === 'no_return_proof'
    ) {
      returnedNotInWarehouseCount += 1;
    }
  });
  returnedInsuranceWithVat = Math.round(returnedInsuranceWithVat * 100) / 100;
  returnedOpeningWithVat = Math.round(returnedOpeningWithVat * 100) / 100;

  const untouchedOpenRows = feeAnomalies.filter(f => f.isInvalidOpeningOnUntouchedReturn);
  const returnedUntouchedOpeningCount = untouchedOpenRows.length;
  const returnedUntouchedOpeningWithVat =
    Math.round(
      untouchedOpenRows.reduce((s, f) => s + Math.round(f.openingPackageFees * 1.14 * 100) / 100, 0) * 100
    ) / 100;
  const forbiddenOpenRows = feeAnomalies.filter(f => f.isForbiddenOpenFeeAnomaly);
  const forbiddenOpenFeeCount = forbiddenOpenRows.length;
  const forbiddenOpenFeeWithVat =
    Math.round(
      forbiddenOpenRows.reduce((s, f) => s + Math.round(f.openingPackageFees * 1.14 * 100) / 100, 0) * 100
    ) / 100;
  const zeroCodDeliveredCount = feeAnomalies.filter(f => f.isZeroCodDeliveredAnomaly).length;
  const productPriceAlerts = internalFraudAlerts.filter(f => f.fraudType === 'product_price_anomaly');
  const productPriceAnomalyCount = productPriceAlerts.length;
  const productPriceAnomalyAmount =
    Math.round(productPriceAlerts.reduce((s, f) => s + f.financialRiskAmount, 0) * 100) / 100;
  const exchangeIssues = exchangeAudits.filter(e => e.oldItemStatusFlag !== 'exchange_ok');
  const exchangeIssueCount = exchangeIssues.length;
  const exchangeRiskAmount =
    Math.round(exchangeIssues.reduce((s, e) => s + e.feeOvercharge, 0) * 100) / 100;

  // Delivery & Pickup Operational SLA + WhatsApp Confirmation vs Return Impact + On Hold Trials
  const nowYmdStr = new Date(nowMs).toISOString().slice(0, 10);
  const dayDiffUtc = (laterYmd?: string, earlierYmd?: string): number => {
    if (!laterYmd || !earlierYmd || !/^\d{4}-\d{2}-\d{2}$/.test(laterYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(earlierYmd)) {
      return 0;
    }
    const msLater = Date.parse(`${laterYmd}T00:00:00Z`);
    const msEarlier = Date.parse(`${earlierYmd}T00:00:00Z`);
    if (!Number.isFinite(msLater) || !Number.isFinite(msEarlier)) return 0;
    return Math.floor((msLater - msEarlier) / 86400000);
  };

  let totalWithExpectedDate = 0;
  let delayedDeliveredCount = 0;
  let overdueActiveCount = 0;
  let returnedAfterDelayCount = 0;
  let pickupDelayedCount = 0;
  let onHoldAffectedCount = 0;
  let waTotalWithStatus = 0;
  let waConfirmedCount = 0;
  let waConfirmedReturnedCount = 0;
  let waNoResponseCount = 0;
  let waNoResponseReturnedCount = 0;
  let waFailedCount = 0;
  let waFailedReturnedCount = 0;
  const deliverySlaItemsRaw: DeliverySlaItem[] = [];
  let hasDeliveriesSlaData = false;

  bostaOpMetaByKey.forEach(op => {
    if (normalizedBrandFilter !== 'all' && normalizeBrandKey(op.brandName) !== normalizedBrandFilter) {
      return;
    }
    hasDeliveriesSlaData = true;
    const stLow = (op.deliveryState || '').toLowerCase();
    const isDelOp = isExplicitDeliveredStatus(op.deliveryState);
    const isRetOp = isReturnedOrUncollectedStatus(op.deliveryState);
    const isCanceledBeforePickup = stLow.includes('cancel');
    const isTerminatedOp = stLow.includes('terminat') || stLow.includes('lost') || stLow.includes('damag');

    const waLow = (op.whatsappStatus || '').trim().toLowerCase();
    if (waLow && waLow !== 'n/a') {
      waTotalWithStatus += 1;
      if (waLow.includes('confirm')) {
        waConfirmedCount += 1;
        if (isRetOp) waConfirmedReturnedCount += 1;
      } else if (waLow.includes('no response') || waLow.includes('no_response')) {
        waNoResponseCount += 1;
        if (isRetOp) waNoResponseReturnedCount += 1;
      } else if (waLow.includes('fail')) {
        waFailedCount += 1;
        if (isRetOp) waFailedReturnedCount += 1;
      }
    }

    if (op.onHoldTrials > 0) {
      onHoldAffectedCount += 1;
    }

    let delayDays = 0;
    let slaCat: DeliverySlaItem['slaCategory'] | null = null;
    if (op.expectedDeliveryDate && /^\d{4}-\d{2}-\d{2}$/.test(op.expectedDeliveryDate)) {
      totalWithExpectedDate += 1;
      if (isDelOp && op.deliveredAt && /^\d{4}-\d{2}-\d{2}$/.test(op.deliveredAt)) {
        const diff = dayDiffUtc(op.deliveredAt, op.expectedDeliveryDate);
        if (diff >= 1) {
          delayDays = diff;
          delayedDeliveredCount += 1;
          slaCat = 'delivered_late';
        }
      } else if (isRetOp && !isCanceledBeforePickup) {
        const refEnd =
          (op.updatedAt && /^\d{4}-\d{2}-\d{2}$/.test(op.updatedAt) ? op.updatedAt : '') ||
          (op.deliveredAt && /^\d{4}-\d{2}-\d{2}$/.test(op.deliveredAt) ? op.deliveredAt : '') ||
          nowYmdStr;
        const diff = dayDiffUtc(refEnd, op.expectedDeliveryDate);
        if (diff >= 1) {
          delayDays = diff;
          returnedAfterDelayCount += 1;
          slaCat = 'returned_after_delay';
        }
      } else if (!isDelOp && !isRetOp && !isCanceledBeforePickup && !isTerminatedOp) {
        const diff = dayDiffUtc(nowYmdStr, op.expectedDeliveryDate);
        if (diff >= 1) {
          delayDays = diff;
          overdueActiveCount += 1;
          slaCat = 'overdue_active';
        }
      }
    }

    let pickupDelayDays = 0;
    if (
      op.expectedPickupDate &&
      op.pickedUpDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(op.expectedPickupDate) &&
      /^\d{4}-\d{2}-\d{2}$/.test(op.pickedUpDate)
    ) {
      const pDiff = dayDiffUtc(op.pickedUpDate, op.expectedPickupDate);
      if (pDiff >= 1) {
        pickupDelayDays = pDiff;
        pickupDelayedCount += 1;
      }
    }

    if (slaCat || pickupDelayDays >= 1 || op.onHoldTrials > 0) {
      const finalCat: DeliverySlaItem['slaCategory'] = slaCat || 'pickup_delayed';
      const reasonParts: string[] = [];
      if (slaCat === 'returned_after_delay') {
        reasonParts.push(
          `ارتجعت بعد تأخير ${delayDays} يوم عن موعد التسليم المتوقع (${op.expectedDeliveryDate})`
        );
      } else if (slaCat === 'overdue_active') {
        reasonParts.push(
          `شحنة جارية متجاوزة لموعد التسليم المتوقع (${op.expectedDeliveryDate}) بـ ${delayDays} يوم`
        );
      } else if (slaCat === 'delivered_late') {
        reasonParts.push(
          `سُلّمت متأخرة ${delayDays} يوم (متوقع ${op.expectedDeliveryDate} ← فعلي ${op.deliveredAt})`
        );
      }
      if (pickupDelayDays >= 1) {
        reasonParts.push(
          `تأخر البيك أب عن الموعد المتوقع بـ ${pickupDelayDays} يوم (${op.expectedPickupDate} ← ${op.pickedUpDate})`
        );
      }
      if (op.onHoldTrials > 0) {
        reasonParts.push(`مرات تعليق On-Hold: ${op.onHoldTrials}`);
      }
      if (op.whatsappStatus) {
        reasonParts.push(`واتساب بوسطة: ${op.whatsappStatus}`);
      }
      if (op.exceptionReason) {
        reasonParts.push(`سبب الاستثناء: ${op.exceptionReason}`);
      }

      deliverySlaItemsRaw.push({
        id: `dsla_${op.trackingKey}`,
        trackingKey: op.trackingKey,
        customerName: op.customerName || undefined,
        customerPhone: op.phoneRaw || undefined,
        brandName: op.brandName || undefined,
        dropoffCity: op.dropoffCity || undefined,
        deliveryState: op.deliveryState,
        expectedPickupDate: op.expectedPickupDate || undefined,
        pickedUpDate: op.pickedUpDate || undefined,
        expectedDeliveryDate: op.expectedDeliveryDate || undefined,
        scheduledAt: op.scheduledAt || undefined,
        actualDeliveredAt: op.deliveredAt || undefined,
        delayDays,
        pickupDelayDays,
        onHoldTrials: op.onHoldTrials,
        whatsappStatus: op.whatsappStatus || undefined,
        notes: op.notes || undefined,
        latestExceptionReason: op.exceptionReason || undefined,
        slaCategory: finalCat,
        reasonSummary: reasonParts.join(' · ')
      });
    }
  });

  const slaOrderPriority: Record<DeliverySlaItem['slaCategory'], number> = {
    returned_after_delay: 0,
    overdue_active: 1,
    delivered_late: 2,
    pickup_delayed: 3
  };
  deliverySlaItemsRaw.sort((a, b) => {
    const pDiff = slaOrderPriority[a.slaCategory] - slaOrderPriority[b.slaCategory];
    if (pDiff !== 0) return pDiff;
    return Math.max(b.delayDays, b.pickupDelayDays) - Math.max(a.delayDays, a.pickupDelayDays);
  });

  const deliverySlaSummary: DeliverySlaSummary = {
    hasDeliveriesSlaData,
    totalWithExpectedDate,
    delayedDeliveredCount,
    overdueActiveCount,
    returnedAfterDelayCount,
    pickupDelayedCount,
    onHoldAffectedCount,
    whatsappStats: {
      totalWithStatus: waTotalWithStatus,
      confirmedCount: waConfirmedCount,
      confirmedReturnedCount: waConfirmedReturnedCount,
      confirmedReturnRate:
        waConfirmedCount > 0 ? Math.round((waConfirmedReturnedCount / waConfirmedCount) * 1000) / 10 : 0,
      noResponseCount: waNoResponseCount,
      noResponseReturnedCount: waNoResponseReturnedCount,
      noResponseReturnRate:
        waNoResponseCount > 0 ? Math.round((waNoResponseReturnedCount / waNoResponseCount) * 1000) / 10 : 0,
      failedCount: waFailedCount,
      failedReturnedCount: waFailedReturnedCount,
      failedReturnRate:
        waFailedCount > 0 ? Math.round((waFailedReturnedCount / waFailedCount) * 1000) / 10 : 0
    },
    items: deliverySlaItemsRaw
  };

  const returnedFeesDeducted =
    Math.round(
      notCollectedCustomer
        .filter(r => r.sheetNetPayout < 0)
        .reduce((s, r) => s + Math.abs(r.sheetNetPayout), 0) * 100
    ) / 100;

  const grossFeeOverchargeAmount =
    Math.round(feeAnomalies.reduce((s, i) => s + i.overchargeEstimate, 0) * 100) / 100;
  const compensatedInCreditsFeeAmount =
    Math.round(
      feeAnomalies
        .filter(i => i.compensatedInCredits)
        .reduce((s, i) => s + (i.creditVoucherAmount || 0), 0) * 100
    ) / 100;
  const netFeeOverchargeAmount =
    Math.round(feeAnomalies.reduce((s, i) => s + i.netUncompensatedOvercharge, 0) * 100) / 100;

  // ============================================================================
  // FORENSIC ENGINE PACK (6 High-Precision Reconciliation Layers):
  // 1) Closed-Equation Per-Cashout Forensic Audit (Carry-over aware, zero false positives)
  // 2) Smart Missing-Order Hunter inside Short Cashouts (1-order & 2-order subset-sum)
  // 3) Phantom / Ghost Cash-out ID Radar (Date-window guarded)
  // 4) Direct Deliveries ↔ Cash Cycles COD Mismatch & Missing Audit
  // 5) Aggregate Cycle Totals Reconciliation (Transactions Cycles vs Cash Cycles)
  // 6) Bank Statement / InstaPay CSV Auto-Matcher
  // ============================================================================
  const round2 = (n: number) => Math.round(n * 100) / 100;

  const parseIsoDayMs = (iso?: string): number | null => {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const ms = Date.parse(`${iso}T00:00:00Z`);
    return Number.isNaN(ms) ? null : ms;
  };

  const parseFlexibleBankDate = (input: unknown): string => {
    const std = formatSheetDateCell(input);
    if (/^\d{4}-\d{2}-\d{2}$/.test(std)) return std;
    const rawStr = toWesternDigits(input).trim();
    if (!rawStr) return '';
    // Handle DD-MMM-YYYY or DD MMM YYYY (common in CIB / NBE / QNB Egypt bank statements)
    const months: Record<string, string> = {
      jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
      jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
    };
    const mNamed = /^(\d{1,2})[\s/-]([a-zA-Z]{3,9})[\s/-](\d{2,4})/.exec(rawStr);
    if (mNamed) {
      const dd = mNamed[1].padStart(2, '0');
      const monKey = mNamed[2].slice(0, 3).toLowerCase();
      const yyyy = mNamed[3].length === 2 ? `20${mNamed[3]}` : mNamed[3];
      if (months[monKey]) return `${yyyy}-${months[monKey]}-${dd}`;
    }
    // Handle DD/MM/YYYY explicitly when bank exports use day-first
    const dmy = /^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})/.exec(rawStr);
    if (dmy) {
      const a = Number(dmy[1]);
      const b = Number(dmy[2]);
      const yyyy = dmy[3];
      // Bank statements in Egypt are predominantly DD/MM/YYYY unless second part > 12
      const day = b > 12 ? b : a;
      const month = b > 12 ? a : b;
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${yyyy}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
    const isoPrefix = /^(\d{4}-\d{2}-\d{2})/.exec(rawStr);
    if (isoPrefix) return isoPrefix[1];
    return std;
  };

  // --- Layer 6 Pre-parse: Bank Statement / InstaPay CSV + EG-ACH PDF ---
  const bankRows: BankStatementRow[] = [];
  const allBankDates: string[] = [];
  const seenBankTxIds = new Set<string>();
  const normalizedExpectedIban = expectedCreditorIban.replace(/\s+/g, '').toUpperCase();

  bankStatementFiles.forEach(file => {
    file.rows.forEach(entry => {
      const raw = entry.raw as Record<string, unknown>;
      const sourceType: 'pdf_ach' | 'csv_xlsx' | 'receipt_ocr' | 'bank_sms' =
        raw._sourceType === 'pdf_ach'
          ? 'pdf_ach'
          : raw._sourceType === 'receipt_ocr'
          ? 'receipt_ocr'
          : raw._sourceType === 'bank_sms'
          ? 'bank_sms'
          : 'csv_xlsx';
      const achStatus = typeof raw._achStatus === 'string' ? raw._achStatus : undefined;
      const achReason = typeof raw._achReason === 'string' ? raw._achReason : undefined;
      const transactionId =
        typeof raw._transactionId === 'string' && raw._transactionId ? raw._transactionId : undefined;
      const batchId = typeof raw._batchId === 'string' && raw._batchId ? raw._batchId : undefined;
      const extractedCashoutId =
        typeof raw._extractedCashoutId === 'string' && raw._extractedCashoutId
          ? raw._extractedCashoutId
          : String(raw['Cashout ID'] || '').trim() || undefined;
      const extractedBrand =
        typeof raw._extractedBrand === 'string' && raw._extractedBrand
          ? raw._extractedBrand
          : undefined;
      const creditorIban =
        typeof raw._creditorIban === 'string' && raw._creditorIban
          ? raw._creditorIban.trim()
          : undefined;
      const creditorBank =
        typeof raw._creditorBank === 'string' && raw._creditorBank
          ? raw._creditorBank.trim()
          : String(raw['Creditor Bank'] || raw['البنك'] || '').trim() || undefined;
      const creditorName =
        typeof raw._creditorName === 'string' && raw._creditorName
          ? raw._creditorName.trim()
          : String(
              raw['Creditor Name'] ||
                raw['Beneficiary Name'] ||
                raw['Account Holder'] ||
                raw['صاحب الحساب'] ||
                raw['المستفيد'] ||
                ''
            ).trim() || undefined;
      const debtorName =
        typeof raw._debtorName === 'string' && raw._debtorName ? raw._debtorName.trim() : undefined;

      const dateStr = parseFlexibleBankDate(
        pickCell(raw, undefined, [
          'value date',
          'settlement date',
          'transaction date',
          'posting date',
          'booking date',
          'تاريخ القيمة',
          'تاريخ العملية',
          'تاريخ المعاملة',
          'date',
          'التاريخ'
        ])
      );
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        allBankDates.push(dateStr);
      }

      const creditRaw = pickCell(raw, undefined, [
        'credit amount',
        'credit',
        'deposits',
        'deposit',
        'money in',
        'inflow',
        'دائن',
        'إيداع',
        'ايداع',
        'وارد',
        'المبلغ المضاف',
        'له'
      ]);
      const debitRaw = pickCell(raw, undefined, [
        'debit amount',
        'debit',
        'withdrawal',
        'withdrawals',
        'money out',
        'outflow',
        'مدين',
        'سحب',
        'منصرف',
        'عليه'
      ]);
      const typeStr = String(
        pickCell(raw, undefined, ['dr/cr', 'cr/dr', 'type', 'transaction type', 'نوع العملية', 'الحركة']) || ''
      )
        .trim()
        .toLowerCase();

      const isRejectedAch = Boolean(achStatus && achStatus.toLowerCase().includes('reject'));
      let depositAmt = 0;
      if (sourceType === 'pdf_ach' || sourceType === 'receipt_ocr' || sourceType === 'bank_sms') {
        const rawAmt = Number(raw._rawAmount ?? parseNumericCell(creditRaw));
        depositAmt = Number.isFinite(rawAmt) ? Math.abs(rawAmt) : 0;
      } else if (creditRaw !== undefined && String(creditRaw).trim() !== '') {
        depositAmt = Math.abs(parseNumericCell(creditRaw));
      } else {
        const genericAmtRaw = pickCell(raw, undefined, [
          'transaction amount',
          'amount',
          'المبلغ',
          'القيمة'
        ]);
        const genericAmt = parseNumericCell(genericAmtRaw);
        const debitVal = Math.abs(parseNumericCell(debitRaw));
        const isExplicitDebit =
          typeStr === 'dr' ||
          typeStr.includes('debit') ||
          typeStr.includes('مدين') ||
          typeStr.includes('سحب') ||
          typeStr.includes('خصم');
        const isExplicitCredit =
          typeStr === 'cr' ||
          typeStr.includes('credit') ||
          typeStr.includes('دائن') ||
          typeStr.includes('إيداع') ||
          typeStr.includes('ايداع') ||
          typeStr.includes('وارد');

        if (isExplicitCredit && genericAmt !== 0) {
          depositAmt = Math.abs(genericAmt);
        } else if (!isExplicitDebit && genericAmt > 0 && debitVal === 0) {
          depositAmt = genericAmt;
        }
      }

      if (depositAmt <= 0 && !isRejectedAch) return;

      const description = String(
        pickCell(raw, undefined, [
          'transaction details',
          'description',
          'narrative',
          'details',
          'particulars',
          'remarks',
          'البيان',
          'التفاصيل',
          'وصف العملية',
          'ملاحظات'
        ]) || ''
      ).trim();

      const reference = String(
        pickCell(raw, undefined, [
          'reference number',
          'transaction ref',
          'reference',
          'ref no',
          'ref',
          'رقم المرجع',
          'المرجع',
          'رقم العملية'
        ]) || ''
      ).trim();

      const dedupeKey = (transactionId || reference || '').trim().toUpperCase();
      const isDuplicateRef = Boolean(dedupeKey && seenBankTxIds.has(dedupeKey));
      if (dedupeKey) seenBankTxIds.add(dedupeKey);

      const normalizedCredIban = (creditorIban || '').replace(/\s+/g, '').toUpperCase();
      const ibanMismatch = Boolean(
        normalizedExpectedIban &&
          normalizedCredIban &&
          normalizedCredIban !== normalizedExpectedIban
      );

      const attachmentPageNumber =
        typeof raw._attachmentPageNumber === 'number' && raw._attachmentPageNumber > 0
          ? raw._attachmentPageNumber
          : sourceType === 'pdf_ach'
          ? entry.rowIndex
          : undefined;

      bankRows.push({
        id: `${file.id}_bank_${entry.rowIndex}`,
        fileId: file.id,
        fileName: file.fileName,
        rowIndex: entry.rowIndex,
        attachmentPageNumber,
        date: dateStr,
        amount: round2(depositAmt),
        description,
        reference,
        sourceType,
        achStatus,
        achReason,
        transactionId,
        batchId,
        extractedCashoutId,
        extractedBrand,
        creditorIban,
        creditorBank,
        creditorName,
        debtorName,
        isDuplicateRef,
        ibanMismatch
      });
    });
  });

  allBankDates.sort();
  const bankDateRange =
    allBankDates.length > 0
      ? { min: allBankDates[0], max: allBankDates[allBankDates.length - 1] }
      : null;

  // Date range of Transactions statement
  const allTxDates: string[] = [];
  ledgerRows.forEach(r => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(r.date)) allTxDates.push(r.date);
  });
  transactionsEntries.forEach(t => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(t.date)) allTxDates.push(t.date);
  });
  allTxDates.sort();
  const txDateRange =
    allTxDates.length > 0 ? { min: allTxDates[0], max: allTxDates[allTxDates.length - 1] } : null;

  // Index non-duplicate sheetRows by sheetCashoutId (account-wide for exact cashout verification)
  const ordersByCashoutId = new Map<string, SheetAuditRow[]>();
  sheetRows.forEach(r => {
    if (r.category === 'duplicate') return;
    if (!r.sheetCashoutId || r.sheetCashoutId === '-') return;
    const list = ordersByCashoutId.get(r.sheetCashoutId) || [];
    list.push(r);
    ordersByCashoutId.set(r.sheetCashoutId, list);
  });

  // Helper for Layer 2: Smart Missing-Order Hunter inside Short Cashout
  const findSuspectedOmittedOrders = (
    linkedOrders: SheetAuditRow[],
    deficitAbs: number,
    matchTolerance: number
  ): SuspectedOmittedOrder[] => {
    if (deficitAbs <= matchTolerance || linkedOrders.length === 0) return [];
    const tol = Math.max(matchTolerance, 2);
    const hits: SuspectedOmittedOrder[] = [];
    const seenSig = new Set<string>();

    // Pass A: Single-order exact/near match on Net Payout or Gross COD
    linkedOrders.forEach(o => {
      const diffNet = round2(Math.abs(o.sheetNetPayout - deficitAbs));
      if (o.sheetNetPayout > 0 && diffNet <= tol) {
        const sig = `net:${o.trackingKey}`;
        if (!seenSig.has(sig)) {
          seenSig.add(sig);
          hits.push({
            trackingKey: o.trackingKey,
            customerName: o.customerName || o.matchedOrder?.customerName,
            brandName: o.brandName,
            sheetGrossAmount: o.sheetGrossAmount,
            sheetNetPayout: o.sheetNetPayout,
            matchType: 'exact_net',
            diffFromDeficit: diffNet
          });
        }
        return;
      }
      const diffCod = round2(Math.abs(o.sheetGrossAmount - deficitAbs));
      if (o.sheetGrossAmount > 0 && diffCod <= tol) {
        const sig = `cod:${o.trackingKey}`;
        if (!seenSig.has(sig)) {
          seenSig.add(sig);
          hits.push({
            trackingKey: o.trackingKey,
            customerName: o.customerName || o.matchedOrder?.customerName,
            brandName: o.brandName,
            sheetGrossAmount: o.sheetGrossAmount,
            sheetNetPayout: o.sheetNetPayout,
            matchType: 'exact_cod',
            diffFromDeficit: diffCod
          });
        }
      }
    });

    // Pass B: Bounded 2-order pair match on Net Payout (when < 3 single matches found)
    const positiveOrders = linkedOrders.filter(o => o.sheetNetPayout > 0);
    if (hits.length < 3 && positiveOrders.length >= 2 && positiveOrders.length <= 450) {
      const pairHits: SuspectedOmittedOrder[] = [];
      for (let i = 0; i < positiveOrders.length; i++) {
        const a = positiveOrders[i];
        if (a.sheetNetPayout >= deficitAbs + tol) continue;
        for (let j = i + 1; j < positiveOrders.length; j++) {
          const b = positiveOrders[j];
          const sum = round2(a.sheetNetPayout + b.sheetNetPayout);
          const diff = round2(Math.abs(sum - deficitAbs));
          if (diff <= tol) {
            pairHits.push({
              trackingKey: a.trackingKey,
              customerName: a.customerName || a.matchedOrder?.customerName,
              brandName: a.brandName,
              sheetGrossAmount: a.sheetGrossAmount,
              sheetNetPayout: a.sheetNetPayout,
              matchType: 'pair_net',
              pairWithTrackingKey: b.trackingKey,
              pairWithCustomerName: b.customerName || b.matchedOrder?.customerName,
              pairCombinedNet: sum,
              diffFromDeficit: diff
            });
            if (pairHits.length >= 12) break;
          }
        }
        if (pairHits.length >= 12) break;
      }
      pairHits.sort((x, y) => x.diffFromDeficit - y.diffFromDeficit);
      pairHits.slice(0, 3).forEach(p => hits.push(p));
    }

    hits.sort((a, b) => a.diffFromDeficit - b.diffFromDeficit);
    return hits.slice(0, 6);
  };

  // --- Layer 1 + 2: Closed-Equation Per-Cashout Forensic Audit ---
  const chronoCashouts = [...transactionsEntries]
    .filter(tx => tx.cashoutAmount > 0 && tx.cashoutId !== '-')
    .sort((a, b) => {
      const da = a.date || '';
      const db = b.date || '';
      if (da !== db) return da.localeCompare(db);
      // Within same day, higher rowIndex in newest-first Bosta CSV is older
      return b.rowIndex - a.rowIndex;
    });

  // Unlinked adjustment ledger rows (Compensations, Packing, Pickup, Balance Adjustment without a Cashout ID)
  const unlinkedAdjLedgerRows = ledgerRows.filter(r => {
    if (r.cashoutId) return false;
    const c = r.category.toLowerCase();
    return (
      c.includes('compensation') ||
      c.includes('packing') ||
      c.includes('packaging') ||
      c.includes('pickup fee') ||
      c.includes('balance adjustment')
    );
  });

  const cashoutAudits: CashoutForensicAuditEntry[] = [];
  const consumedBankRowIds = new Set<string>();

  chronoCashouts.forEach((tx, idx) => {
    const prevTx = idx > 0 ? chronoCashouts[idx - 1] : null;
    const expectedFromOrdersNet = round2(
      tx.linkedNetTotal + tx.linkedAdjustmentsTotal - tx.transferFees
    );
    const rawVariance = round2(tx.cashoutAmount - expectedFromOrdersNet);

    const priorCarryOverBalance =
      prevTx && prevTx.balanceAfterCashout !== null ? prevTx.balanceAfterCashout : null;
    const endingBalanceAfterCashout = tx.balanceAfterCashout;

    // Sum still-unlinked adjustments strictly between previous cashout date and this cashout date (or <=14d before first cashout)
    let periodUnlinkedAdjustments = 0;
    if (tx.date) {
      unlinkedAdjLedgerRows.forEach(r => {
        if (!r.date) return;
        if (prevTx && prevTx.date) {
          if (r.date > prevTx.date && r.date <= tx.date) {
            periodUnlinkedAdjustments = round2(periodUnlinkedAdjustments + r.amount);
          }
        } else {
          const t1 = Date.parse(r.date);
          const t2 = Date.parse(tx.date);
          if (Number.isFinite(t1) && Number.isFinite(t2)) {
            const diffDays = Math.round((t2 - t1) / 86400000);
            if (diffDays >= 0 && diffDays <= 14) {
              periodUnlinkedAdjustments = round2(periodUnlinkedAdjustments + r.amount);
            }
          }
        }
      });
    }

    const hasCarryOverMath =
      priorCarryOverBalance !== null && endingBalanceAfterCashout !== null;
    const expectedWithCarryOver = hasCarryOverMath
      ? round2(expectedFromOrdersNet + priorCarryOverBalance - endingBalanceAfterCashout)
      : null;
    const expectedWithPeriodAdj =
      expectedWithCarryOver !== null && periodUnlinkedAdjustments !== 0
        ? round2(expectedWithCarryOver + periodUnlinkedAdjustments)
        : null;

    let verdict: CashoutForensicVerdict = 'verified_exact';
    let unexplainedVariance = 0;
    let suspectedOmittedOrders: SuspectedOmittedOrder[] = [];
    let reasonSummary = '';

    if (tx.linkedOrderCount === 0) {
      verdict = 'unlinked_no_cycles';
      unexplainedVariance = 0;
      reasonSummary =
        'دفعة تحويل موجودة في Transactions بدون بوالص مربوطة بها في شيت Cash Cycles المرفوع (ارفع شيت Cash Cycles لنفس الفترة لتدقيق بوالصها).';
    } else if (Math.abs(rawVariance) <= toleranceEgp) {
      verdict = 'verified_exact';
      unexplainedVariance = 0;
      reasonSummary =
        'مطابقة 100% — المبلغ المحوّل يطابق مجموع صافي البوالص والتسويات ورسوم التحويل بدقة تامة.';
    } else if (
      expectedWithCarryOver !== null &&
      Math.abs(tx.cashoutAmount - expectedWithCarryOver) <= toleranceEgp
    ) {
      verdict = 'explained_by_carryover';
      unexplainedVariance = 0;
      reasonSummary = `الفرق (${rawVariance > 0 ? '+' : ''}${rawVariance.toLocaleString()} ج.م) مُفسَّر بالكامل بالرصيد المرحّل من الدفعة السابقة (${priorCarryOverBalance!.toLocaleString()} ج.م) والمتبقي بالمحفظة (${endingBalanceAfterCashout!.toLocaleString()} ج.م).`;
    } else if (
      expectedWithPeriodAdj !== null &&
      Math.abs(tx.cashoutAmount - expectedWithPeriodAdj) <= toleranceEgp
    ) {
      verdict = 'explained_by_carryover';
      unexplainedVariance = 0;
      reasonSummary = `الفرق مُفسَّر بالرصيد المرحّل (${priorCarryOverBalance!.toLocaleString()} ج.م) وتسويات/خصومات الفترة غير المربوطة برقم دفعة (${periodUnlinkedAdjustments.toLocaleString()} ج.م).`;
    } else {
      // Choose conservative minimum residual so we never overstate a shortfall
      const candidates = [rawVariance];
      if (expectedWithCarryOver !== null) {
        candidates.push(round2(tx.cashoutAmount - expectedWithCarryOver));
      }
      if (expectedWithPeriodAdj !== null) {
        candidates.push(round2(tx.cashoutAmount - expectedWithPeriodAdj));
      }
      unexplainedVariance = candidates.reduce((best, cur) =>
        Math.abs(cur) < Math.abs(best) ? cur : best
      );

      if (unexplainedVariance < -toleranceEgp) {
        verdict = 'short_cashout_deficit';
        const linkedOrders = ordersByCashoutId.get(tx.cashoutId) || [];
        suspectedOmittedOrders = findSuspectedOmittedOrders(
          linkedOrders,
          Math.abs(unexplainedVariance),
          toleranceEgp
        );
        const suspectHint =
          suspectedOmittedOrders.length > 0
            ? suspectedOmittedOrders[0].matchType === 'pair_net'
              ? ` · مشتبه بسقوط بوليصتين: ${suspectedOmittedOrders[0].trackingKey} + ${rowSafePair(suspectedOmittedOrders[0])}`
              : ` · بوليصة مطابقة للفرق: ${suspectedOmittedOrders[0].trackingKey} (${suspectedOmittedOrders[0].sheetNetPayout.toLocaleString()} ج.م)`
            : '';
        reasonSummary = `عجز حقيقي في دفعة التحويل بقيمة ${Math.abs(unexplainedVariance).toLocaleString()} ج.م — المحوّل (${tx.cashoutAmount.toLocaleString()} ج.م) أقل من صافي بوالص الدفعة المستحق (${expectedFromOrdersNet.toLocaleString()} ج.م)${suspectHint}`;
      } else if (unexplainedVariance > toleranceEgp) {
        verdict = 'surplus_or_partial_cycles';
        const linkedOrders = ordersByCashoutId.get(tx.cashoutId) || [];
        const brandsInCashout = Array.from(
          new Set(linkedOrders.map(o => (o.brandName || '').trim()).filter(Boolean))
        );
        const brandHint =
          brandsInCashout.length > 0 ? ` (براند: ${brandsInCashout.join('، ')} فقط)` : '';
        reasonSummary = `تم قراءة ${tx.linkedOrderCount} بوليصة${brandHint} بصافي ${tx.linkedNetTotal.toLocaleString()} ج.م، بينما المحوّل أعلى بـ +${unexplainedVariance.toLocaleString()} ج.م — ارفع شيت Cash Cycles لباقي البراندات أو الأيام الأقدم المشمولة بهذه الدفعة.`;
      } else {
        verdict = 'verified_exact';
        unexplainedVariance = 0;
        reasonSummary = 'مطابقة مالية ضمن هامش السماحية المحدد.';
      }
    }

    const cashoutLinkedRows = ordersByCashoutId.get(tx.cashoutId) || [];
    const linkedBrandNames = Array.from(
      new Set(cashoutLinkedRows.map(o => (o.brandName || '').trim()).filter(Boolean))
    );
    const expectedFromTxCyclesNet =
      tx.collectionCycleAmount > 0 || tx.bostaFeesCycleAmount > 0
        ? round2(tx.collectionCycleAmount - tx.bostaFeesCycleAmount)
        : undefined;

    cashoutAudits.push({
      id: `forensic_${tx.cashoutId}_${idx}`,
      cashoutId: tx.cashoutId,
      date: tx.date,
      cashoutAmount: tx.cashoutAmount,
      transferFees: tx.transferFees,
      linkedOrderCount: tx.linkedOrderCount,
      linkedDeliveredCount: tx.linkedDeliveredCount,
      linkedReturnedCount: tx.linkedReturnedCount,
      linkedGrossTotal: tx.linkedGrossTotal,
      linkedFeesTotal: tx.linkedFeesTotal,
      linkedNetTotal: tx.linkedNetTotal,
      linkedAdjustmentsTotal: tx.linkedAdjustmentsTotal,
      linkedCompensationsTotal: tx.linkedCompensationsTotal,
      linkedPackingTotal: tx.linkedPackingTotal,
      linkedPickupTotal: tx.linkedPickupTotal,
      expectedFromOrdersNet,
      priorCarryOverBalance,
      endingBalanceAfterCashout,
      periodUnlinkedAdjustments,
      expectedWithCarryOver,
      rawVariance,
      unexplainedVariance,
      verdict,
      suspectedOmittedOrders,
      bankMatchStatus: 'no_bank_sheet',
      linkedBrandNames: linkedBrandNames.length > 0 ? linkedBrandNames : undefined,
      expectedFromTxCyclesNet,
      reasonSummary
    });
  });

  function rowSafePair(s: SuspectedOmittedOrder): string {
    return s.pairWithTrackingKey || '';
  }

  // --- Layer 6: Smart Bank Statement & EG-ACH PDF Auto-Matching against Cashouts ---
  const hasBankStatementSheet = bankStatementFiles.length > 0;
  const bankSuggestedMatches: BankSuggestedMatch[] = [];

  if (hasBankStatementSheet) {
    const bankTol = Math.max(toleranceEgp, 2);
    const isBostaDesc = (row: BankStatementRow): boolean => {
      const txt = `${row.description} ${row.reference} ${row.debtorName || ''}`.toLowerCase();
      return (
        txt.includes('bosta') ||
        txt.includes('بوسطة') ||
        txt.includes('بوسطه') ||
        txt.includes('bostah') ||
        txt.includes('turbo') ||
        txt.includes('تيربو') ||
        txt.includes('aramex') ||
        txt.includes('mylerz')
      );
    };
    const isRejectedRow = (row: BankStatementRow): boolean =>
      Boolean(row.achStatus && row.achStatus.toLowerCase().includes('reject'));

    const dayDiff = (bankDate: string, txDate: string): number | null => {
      const bMs = parseIsoDayMs(bankDate);
      const tMs = parseIsoDayMs(txDate);
      if (bMs === null || tMs === null) return null;
      return Math.round((bMs - tMs) / 86400000);
    };

    const applyBankHitToCashout = (
      ca: CashoutForensicAuditEntry,
      hit: BankStatementRow,
      opts?: { combinedCashoutIds?: string[]; overrideStatus?: BankMatchStatus }
    ) => {
      const rejected = isRejectedRow(hit);
      consumedBankRowIds.add(hit.id);
      if (opts?.combinedCashoutIds && opts.combinedCashoutIds.length > 1) {
        hit.matchedCashoutIds = opts.combinedCashoutIds;
        hit.matchedCashoutId = opts.combinedCashoutIds[0];
      } else {
        hit.matchedCashoutId = ca.cashoutId;
      }
      const diff = rejected ? -ca.cashoutAmount : round2(hit.amount - ca.cashoutAmount);
      hit.matchDiff = diff;
      ca.bankMatchedDate = hit.date;
      ca.bankMatchedAmount = rejected ? 0 : hit.amount;
      ca.bankMatchedDescription = hit.description;
      ca.bankMatchedRef = hit.transactionId || hit.reference;
      ca.bankDepositDiff = diff;
      ca.bankSourceType = hit.sourceType;
      ca.bankAchStatus = hit.achStatus;
      ca.bankAchReason = hit.achReason;
      ca.bankCreditorIban = hit.creditorIban;
      ca.bankCreditorBank = hit.creditorBank;
      ca.bankCreditorName = hit.creditorName;
      ca.bankDebtorName = hit.debtorName;
      ca.bankIbanMismatch = hit.ibanMismatch;
      ca.bankMatchedFileId = hit.fileId;
      ca.bankMatchedFileName = hit.fileName;
      ca.bankMatchedPageNumber = hit.attachmentPageNumber;
      if (opts?.combinedCashoutIds && opts.combinedCashoutIds.length > 1) {
        ca.bankCombinedCashoutIds = opts.combinedCashoutIds;
      }
      if (rejected) {
        ca.bankMatchStatus = 'bank_rejected_advice';
      } else if (opts?.overrideStatus) {
        ca.bankMatchStatus = opts.overrideStatus;
      } else {
        ca.bankMatchStatus = diff < -bankTol ? 'bank_short_deposit' : 'bank_matched_exact';
      }
    };

    // Pass 0: Manual explicit bank link overrides (bankRowId -> cashoutId)
    Object.entries(manualBankMatches).forEach(([bankRowId, targetCashoutId]) => {
      const br = bankRows.find(b => b.id === bankRowId && !consumedBankRowIds.has(b.id));
      const ca = cashoutAudits.find(
        c => c.cashoutId === targetCashoutId && c.bankMatchStatus === 'no_bank_sheet'
      );
      if (br && ca) {
        applyBankHitToCashout(ca, br);
      }
    });

    // Pass 1: Explicit Cashout ID in PDF Remittance (`extractedCashoutId`) or Bank description/reference
    cashoutAudits.forEach(ca => {
      if (ca.bankMatchStatus !== 'no_bank_sheet') return;
      if (ca.cashoutId.length < 4) return;
      const needle = ca.cashoutId.toLowerCase();
      const hit =
        bankRows.find(
          br =>
            !consumedBankRowIds.has(br.id) &&
            !br.isDuplicateRef &&
            br.extractedCashoutId &&
            br.extractedCashoutId.toLowerCase() === needle
        ) ||
        bankRows.find(
          br =>
            !consumedBankRowIds.has(br.id) &&
            !br.isDuplicateRef &&
            `${br.description} ${br.reference}`.toLowerCase().includes(needle)
        );
      if (hit) {
        applyBankHitToCashout(ca, hit);
      }
    });

    // Pass 2: Exact Amount (or amount - 25 transfer fee) within -2 .. +10 days
    cashoutAudits.forEach(ca => {
      if (ca.bankMatchStatus !== 'no_bank_sheet') return;
      const candidates = bankRows
        .filter(br => {
          if (consumedBankRowIds.has(br.id) || br.isDuplicateRef || isRejectedRow(br)) return false;
          const d = dayDiff(br.date, ca.date);
          if (d !== null && (d < -2 || d > 10)) return false;
          const exactDiff = Math.abs(br.amount - ca.cashoutAmount);
          const minusFeeDiff = Math.abs(br.amount - (ca.cashoutAmount - 25));
          return exactDiff <= bankTol || (ca.cashoutAmount > 50 && minusFeeDiff <= 2);
        })
        .sort((a, b) => {
          const aExact = Math.abs(a.amount - ca.cashoutAmount) <= bankTol ? 0 : 1;
          const bExact = Math.abs(b.amount - ca.cashoutAmount) <= bankTol ? 0 : 1;
          if (aExact !== bExact) return aExact - bExact;
          const aBosta = isBostaDesc(a) ? 0 : 1;
          const bBosta = isBostaDesc(b) ? 0 : 1;
          if (aBosta !== bBosta) return aBosta - bBosta;
          const da = Math.abs(dayDiff(a.date, ca.date) ?? 5);
          const db = Math.abs(dayDiff(b.date, ca.date) ?? 5);
          return da - db;
        });

      const best = candidates[0];
      if (best) {
        applyBankHitToCashout(ca, best, { overrideStatus: 'bank_matched_exact' });
      }
    });

    // Pass 2B: Combined Multi-Cashout Deposit (1 bank deposit covering 2 or 3 cashouts merged together)
    const unmatchedCashouts = cashoutAudits.filter(c => c.bankMatchStatus === 'no_bank_sheet');
    if (unmatchedCashouts.length >= 2) {
      const unclaimedBankRows = bankRows.filter(
        br => !consumedBankRowIds.has(br.id) && !br.isDuplicateRef && !isRejectedRow(br) && br.amount > 0
      );
      unclaimedBankRows.forEach(br => {
        if (consumedBankRowIds.has(br.id)) return;
        const nearby = cashoutAudits.filter(c => {
          if (c.bankMatchStatus !== 'no_bank_sheet') return false;
          const d = dayDiff(br.date, c.date);
          return d === null || (d >= -2 && d <= 8);
        });
        if (nearby.length < 2 || nearby.length > 40) return;

        let matchedPair: CashoutForensicAuditEntry[] | null = null;
        for (let i = 0; i < nearby.length && !matchedPair; i++) {
          for (let j = i + 1; j < nearby.length; j++) {
            const sum2 = round2(nearby[i].cashoutAmount + nearby[j].cashoutAmount);
            if (Math.abs(br.amount - sum2) <= bankTol || Math.abs(br.amount - (sum2 - 25)) <= 3) {
              matchedPair = [nearby[i], nearby[j]];
              break;
            }
          }
        }
        if (!matchedPair && nearby.length <= 25) {
          for (let i = 0; i < nearby.length && !matchedPair; i++) {
            for (let j = i + 1; j < nearby.length && !matchedPair; j++) {
              for (let k = j + 1; k < nearby.length; k++) {
                const sum3 = round2(
                  nearby[i].cashoutAmount + nearby[j].cashoutAmount + nearby[k].cashoutAmount
                );
                if (Math.abs(br.amount - sum3) <= bankTol || Math.abs(br.amount - (sum3 - 25)) <= 3) {
                  matchedPair = [nearby[i], nearby[j], nearby[k]];
                  break;
                }
              }
            }
          }
        }
        if (matchedPair) {
          const ids = matchedPair.map(m => m.cashoutId);
          const totalSum = round2(matchedPair.reduce((s, m) => s + m.cashoutAmount, 0));
          consumedBankRowIds.add(br.id);
          br.matchedCashoutIds = ids;
          br.matchedCashoutId = ids[0];
          br.matchDiff = round2(br.amount - totalSum);
          matchedPair.forEach(m => {
            m.bankMatchStatus = 'bank_matched_exact';
            m.bankMatchedDate = br.date;
            m.bankMatchedAmount = br.amount;
            m.bankMatchedDescription = `تحويل مجمّع (${ids.join(' + ')}) · ${br.description}`;
            m.bankMatchedRef = br.transactionId || br.reference;
            m.bankDepositDiff = br.matchDiff;
            m.bankSourceType = br.sourceType;
            m.bankCreditorIban = br.creditorIban;
            m.bankCreditorBank = br.creditorBank;
            m.bankCreditorName = br.creditorName;
            m.bankDebtorName = br.debtorName;
            m.bankIbanMismatch = br.ibanMismatch;
            m.bankMatchedFileId = br.fileId;
            m.bankMatchedFileName = br.fileName;
            m.bankMatchedPageNumber = br.attachmentPageNumber;
            m.bankCombinedCashoutIds = ids;
          });
        }
      });
    }

    // Pass 3: Carrier-tagged Short Deposit in date window
    cashoutAudits.forEach(ca => {
      if (ca.bankMatchStatus !== 'no_bank_sheet') return;
      const candidates = bankRows
        .filter(br => {
          if (consumedBankRowIds.has(br.id) || br.isDuplicateRef || isRejectedRow(br)) return false;
          if (!isBostaDesc(br)) return false;
          const d = dayDiff(br.date, ca.date);
          if (d !== null && (d < -2 || d > 10)) return false;
          return br.amount > 0 && br.amount < ca.cashoutAmount - bankTol;
        })
        .sort((a, b) => {
          const da = Math.abs(dayDiff(a.date, ca.date) ?? 5);
          const db = Math.abs(dayDiff(b.date, ca.date) ?? 5);
          return da - db;
        });
      const best = candidates[0];
      if (best) {
        applyBankHitToCashout(ca, best, { overrideStatus: 'bank_short_deposit' });
      }
    });

    // Pass 3B: Fuzzy Smart Suggestions (±5 business days & up to 50 EGP bank/transfer fee variance)
    const stillUnmatchedCashouts = cashoutAudits.filter(c => c.bankMatchStatus === 'no_bank_sheet');
    const stillUnclaimedBank = bankRows.filter(
      br => !consumedBankRowIds.has(br.id) && !br.isDuplicateRef && !isRejectedRow(br) && br.amount > 0
    );
    stillUnmatchedCashouts.forEach(ca => {
      const candidate = stillUnclaimedBank
        .map(br => {
          const d = dayDiff(br.date, ca.date);
          const diffAmt = round2(br.amount - ca.cashoutAmount);
          const absAmtDiff = Math.abs(diffAmt);
          const inWindow = d === null || (d >= -4 && d <= 12);
          if (!inWindow || absAmtDiff > 55) return null;
          return { br, d, diffAmt, absAmtDiff };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .sort((a, b) => a.absAmtDiff - b.absAmtDiff)[0];

      if (candidate) {
        const suggestion: BankSuggestedMatch = {
          bankRowId: candidate.br.id,
          bankDate: candidate.br.date,
          bankAmount: candidate.br.amount,
          bankDescription: candidate.br.description,
          bankReference: candidate.br.transactionId || candidate.br.reference,
          cashoutIds: [ca.cashoutId],
          totalCashoutAmount: ca.cashoutAmount,
          diff: candidate.diffAmt,
          confidence: candidate.absAmtDiff <= 26 ? 'high' : 'medium',
          reason:
            candidate.diffAmt < 0
              ? `فرق ${Math.abs(candidate.diffAmt)} ج.م (محتمل مصاريف تحويل بنكي)${candidate.d !== null ? ` · فرق ${candidate.d} يوم` : ''}`
              : `فرق +${candidate.diffAmt} ج.م${candidate.d !== null ? ` · فرق ${candidate.d} يوم` : ''}`
        };
        ca.bankSuggestedMatch = suggestion;
        candidate.br.suggestedMatch = suggestion;
        bankSuggestedMatches.push(suggestion);
      }
    });

    // Pass 4: Remaining unmatched cashouts → check Bank Statement date range to prevent false alarms
    cashoutAudits.forEach(ca => {
      if (ca.bankMatchStatus !== 'no_bank_sheet') return;
      if (bankDateRange && /^\d{4}-\d{2}-\d{2}$/.test(ca.date)) {
        if (ca.date < bankDateRange.min || ca.date > bankDateRange.max) {
          ca.bankMatchStatus = 'bank_outside_range';
          return;
        }
      }
      ca.bankMatchStatus = 'bank_missing_deposit';
      ca.bankDepositDiff = -ca.cashoutAmount;
    });
  }

  // Sort cashout audits newest-first with deficits & missing bank deposits highlighted first
  cashoutAudits.sort((a, b) => {
    const aAlert =
      a.verdict === 'short_cashout_deficit' ||
      a.bankMatchStatus === 'bank_missing_deposit' ||
      a.bankMatchStatus === 'bank_short_deposit'
        ? 0
        : 1;
    const bAlert =
      b.verdict === 'short_cashout_deficit' ||
      b.bankMatchStatus === 'bank_missing_deposit' ||
      b.bankMatchStatus === 'bank_short_deposit'
        ? 0
        : 1;
    if (aAlert !== bAlert) return aAlert - bAlert;
    return (b.date || '').localeCompare(a.date || '');
  });

  // --- Layer 3: Phantom / Ghost Cash-out ID Radar (Date-window guarded) ---
  const phantomCashoutOrders: PhantomCashoutOrderAlert[] = [];
  if (transactionFiles.length > 0 && (cashoutMap.size > 0 || ledgerRows.length > 0)) {
    const knownTxIdsAndCashoutIds = new Set<string>();
    cashoutMap.forEach((_v, k) => knownTxIdsAndCashoutIds.add(k));
    ledgerRows.forEach(r => {
      if (r.cashoutId) knownTxIdsAndCashoutIds.add(r.cashoutId);
      if (r.transactionId) knownTxIdsAndCashoutIds.add(r.transactionId);
    });

    // Determine date bounds per unknown cashoutId across all rows sharing that ID
    const unknownCashoutDates = new Map<string, string[]>();
    filteredSheetRows.forEach(r => {
      if (r.category === 'duplicate') return;
      if (!r.sheetCashoutId || r.sheetCashoutId === '-') return;
      if (knownTxIdsAndCashoutIds.has(r.sheetCashoutId)) return;
      const d = r.sheetPaidAt || r.sheetDeliveredAt || r.sheetDate || '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        const list = unknownCashoutDates.get(r.sheetCashoutId) || [];
        list.push(d);
        unknownCashoutDates.set(r.sheetCashoutId, list);
      }
    });

    filteredSheetRows.forEach(r => {
      if (r.category === 'duplicate') return;
      if (!r.sheetCashoutId || r.sheetCashoutId === '-') return;
      if (knownTxIdsAndCashoutIds.has(r.sheetCashoutId)) return;

      const refDate = r.sheetPaidAt || r.sheetDeliveredAt || r.sheetDate || '';
      const groupDates = unknownCashoutDates.get(r.sheetCashoutId) || [];
      let isInsideTxWindow = false;
      if (txDateRange) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(refDate)) {
          isInsideTxWindow = refDate >= txDateRange.min && refDate <= txDateRange.max;
        } else if (groupDates.length > 0) {
          isInsideTxWindow = groupDates.some(
            gd => gd >= txDateRange.min && gd <= txDateRange.max
          );
        }
      }

      const status: PhantomCashoutOrderAlert['status'] = isInsideTxWindow
        ? 'phantom_missing_in_tx'
        : 'outside_tx_date_range';

      phantomCashoutOrders.push({
        id: `phantom_${r.id}`,
        trackingKey: r.trackingKey,
        customerName: r.customerName || r.matchedOrder?.customerName,
        brandName: r.brandName,
        sheetCashoutId: r.sheetCashoutId,
        sheetPaymentStatus: r.sheetPaymentStatus || 'Paid',
        sheetPaidAt: r.sheetPaidAt,
        sheetDeliveredAt: r.sheetDeliveredAt,
        sheetGrossAmount: r.sheetGrossAmount,
        sheetFeesAmount: r.sheetFeesAmount,
        sheetNetPayout: r.sheetNetPayout,
        status,
        reasonSummary: isInsideTxWindow
          ? `تحويل وهمي / غير موجود بـ Transactions: الشحنة مختومة بكود (${r.sheetCashoutId}) بتاريخ ${refDate || '-'} ضمن فترة كشف الحساب (${txDateRange!.min} ← ${txDateRange!.max}) لكن هذا الكود غير موجود تماماً في Transactions!`
          : `كود الدفعة (${r.sheetCashoutId}) بتاريخ ${refDate || '-'} يقع خارج نطاق تواريخ ملف Transactions المرفوع (${txDateRange ? `${txDateRange.min} ← ${txDateRange.max}` : 'غير محدد'}).`
      });
    });

    phantomCashoutOrders.sort((a, b) => {
      if (a.status !== b.status) {
        return a.status === 'phantom_missing_in_tx' ? -1 : 1;
      }
      return b.sheetNetPayout - a.sheetNetPayout;
    });
  }

  // --- Layer 4: Direct Deliveries ↔ Cash Cycles Cross-Sheet Mismatch Audit ---
  const deliveriesVsCyclesMismatches: DeliveriesVsCyclesMismatchAlert[] = [];
  if (bostaOrderFiles.length > 0 && cashCycleFiles.length > 0) {
    bostaOpMetaByKey.forEach(op => {
      if (normalizedBrandFilter !== 'all') {
        if (normalizeBrandKey(op.brandName) !== normalizedBrandFilter) return;
      }
      const isDeliv =
        isExplicitDeliveredStatus(op.deliveryState) &&
        !isReturnedOrUncollectedStatus(op.deliveryState);
      const cc = cashCyclesByKey.get(op.trackingKey);

      if (cc) {
        if (!isDeliv) return;
        const ccReturned = isReturnedOrUncollectedStatus(cc.orderStatus);
        const ccCollected = round2(cc.cod + (cc.onlinePaymentAmount || 0) + (cc.depositAmount || 0));
        const codDiff = round2(op.codAmount - ccCollected);
        if (op.codAmount > toleranceEgp && ccCollected <= 0 && !cc.isCarrierOnlinePayment && !ccReturned) {
          deliveriesVsCyclesMismatches.push({
            id: `dvc_${op.trackingKey}`,
            trackingKey: op.trackingKey,
            customerName: op.customerName || undefined,
            brandName: op.brandName || undefined,
            dropoffCity: op.dropoffCity || undefined,
            deliveriesState: op.deliveryState,
            deliveriesDate: op.deliveredAt || undefined,
            cyclesStatus: cc.orderStatus || '-',
            deliveriesCod: op.codAmount,
            cyclesCod: ccCollected,
            codDifference: codDiff,
            cyclesNet: cc.net,
            cyclesCashoutId: cc.cashoutId || undefined,
            mismatchKind: 'cod_zero_in_cycles',
            reasonSummary: `تضارب خطير: الشحنة مسلّمة في Deliveries بقيمة COD (${op.codAmount.toLocaleString()} ج.م) لكنها نزلت في Cash Cycles بـ 0 ج.م!`
          });
        } else if (op.codAmount > toleranceEgp && codDiff > toleranceEgp && !cc.isCarrierOnlinePayment && !ccReturned) {
          deliveriesVsCyclesMismatches.push({
            id: `dvc_${op.trackingKey}`,
            trackingKey: op.trackingKey,
            customerName: op.customerName || undefined,
            brandName: op.brandName || undefined,
            dropoffCity: op.dropoffCity || undefined,
            deliveriesState: op.deliveryState,
            deliveriesDate: op.deliveredAt || undefined,
            cyclesStatus: cc.orderStatus || '-',
            deliveriesCod: op.codAmount,
            cyclesCod: ccCollected,
            codDifference: codDiff,
            cyclesNet: cc.net,
            cyclesCashoutId: cc.cashoutId || undefined,
            mismatchKind: 'cod_short_in_cycles',
            reasonSummary: `تضارب قيمة التحصيل: Deliveries مسجّل ${op.codAmount.toLocaleString()} ج.م بينما Cash Cycles سجّل ${ccCollected.toLocaleString()} ج.م فقط (عجز ${codDiff.toLocaleString()} ج.م)!`
          });
        } else if (op.codAmount > 0 && codDiff < -toleranceEgp && !cc.isCarrierOnlinePayment) {
          deliveriesVsCyclesMismatches.push({
            id: `dvc_${op.trackingKey}`,
            trackingKey: op.trackingKey,
            customerName: op.customerName || undefined,
            brandName: op.brandName || undefined,
            dropoffCity: op.dropoffCity || undefined,
            deliveriesState: op.deliveryState,
            deliveriesDate: op.deliveredAt || undefined,
            cyclesStatus: cc.orderStatus || '-',
            deliveriesCod: op.codAmount,
            cyclesCod: ccCollected,
            codDifference: codDiff,
            cyclesNet: cc.net,
            cyclesCashoutId: cc.cashoutId || undefined,
            mismatchKind: 'cod_higher_in_cycles',
            reasonSummary: `Cash Cycles سجّل تحصيل (${ccCollected.toLocaleString()} ج.م) أعلى من Deliveries (${op.codAmount.toLocaleString()} ج.م) بفارق +${Math.abs(codDiff).toLocaleString()} ج.م.`
          });
        }
      } else if (isDeliv && op.codAmount > toleranceEgp) {
        deliveriesVsCyclesMismatches.push({
          id: `dvc_miss_${op.trackingKey}`,
          trackingKey: op.trackingKey,
          customerName: op.customerName || undefined,
          brandName: op.brandName || undefined,
          dropoffCity: op.dropoffCity || undefined,
          deliveriesState: op.deliveryState,
          deliveriesDate: op.deliveredAt || undefined,
          cyclesStatus: 'غير موجودة في Cash Cycles',
          deliveriesCod: op.codAmount,
          cyclesCod: 0,
          codDifference: op.codAmount,
          cyclesNet: 0,
          mismatchKind: 'delivered_missing_in_cycles',
          reasonSummary: `مسلّمة في Deliveries بتاريخ ${op.deliveredAt || '-'} بقيمة COD (${op.codAmount.toLocaleString()} ج.م) ولم تظهر نهائياً في شيت Cash Cycles المرفوع!`
        });
      }
    });

    const dvcOrder: Record<DeliveriesVsCyclesMismatchAlert['mismatchKind'], number> = {
      cod_zero_in_cycles: 0,
      cod_short_in_cycles: 1,
      delivered_missing_in_cycles: 2,
      cod_higher_in_cycles: 3
    };
    deliveriesVsCyclesMismatches.sort((a, b) => {
      const kd = dvcOrder[a.mismatchKind] - dvcOrder[b.mismatchKind];
      if (kd !== 0) return kd;
      return b.codDifference - a.codDifference;
    });
  }

  // --- Layer 5: Aggregate Cycle Totals Reconciliation (Transactions vs Cash Cycles) ---
  const uniqueCashCycleSheetRows = sheetRows.filter(
    r => r.fileRole === 'cash_cycles' && r.category !== 'duplicate'
  );
  const allCycleDates: string[] = [];
  let sheetsAllCodTotal = 0;
  let sheetsAllFeesTotal = 0;
  let sheetsAllNetTotal = 0;
  let sheetsPaidCodTotal = 0;
  let sheetsPaidFeesTotal = 0;
  let sheetsPaidNetTotal = 0;

  uniqueCashCycleSheetRows.forEach(r => {
    const d = r.sheetPaidAt || r.sheetDeliveredAt || r.sheetDate || '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) allCycleDates.push(d);
    sheetsAllCodTotal += r.sheetGrossAmount;
    sheetsAllFeesTotal += r.sheetFeesAmount;
    sheetsAllNetTotal += r.sheetNetPayout;
    const isRowPaidOrCycled = Boolean(r.sheetCashoutId) || isExplicitPaid(r.sheetPaymentStatus);
    if (isRowPaidOrCycled) {
      sheetsPaidCodTotal += r.sheetGrossAmount;
      sheetsPaidFeesTotal += r.sheetFeesAmount;
      sheetsPaidNetTotal += r.sheetNetPayout;
    }
  });
  allCycleDates.sort();
  const cyclesDateRange =
    allCycleDates.length > 0
      ? { min: allCycleDates[0], max: allCycleDates[allCycleDates.length - 1] }
      : null;

  const hasBothCycleSheets = transactionFiles.length > 0 && cashCycleFiles.length > 0;
  const txCollectionCyclesRounded = round2(totalCollectionCycles);
  const txFeesCyclesRounded = round2(totalBostaFeesCycles);
  const txNetCyclesRounded = round2(totalCollectionCycles - totalBostaFeesCycles);
  sheetsAllCodTotal = round2(sheetsAllCodTotal);
  sheetsAllFeesTotal = round2(sheetsAllFeesTotal);
  sheetsAllNetTotal = round2(sheetsAllNetTotal);
  sheetsPaidCodTotal = round2(sheetsPaidCodTotal);
  sheetsPaidFeesTotal = round2(sheetsPaidFeesTotal);
  sheetsPaidNetTotal = round2(sheetsPaidNetTotal);

  const collectionGapVsPaid = round2(txCollectionCyclesRounded - sheetsPaidCodTotal);
  const feesGapVsPaid = round2(txFeesCyclesRounded - sheetsPaidFeesTotal);
  const netCycleGapVsPaid = round2(txNetCyclesRounded - sheetsPaidNetTotal);

  let cycleNoteAr = '';
  if (!hasBothCycleSheets) {
    cycleNoteAr = 'ارفع ملفي Cash Cycles و Transactions معاً لتفعيل مطابقة إجماليات الدورات.';
  } else if (
    Math.abs(collectionGapVsPaid) <= Math.max(toleranceEgp * 5, 10) &&
    Math.abs(feesGapVsPaid) <= Math.max(toleranceEgp * 5, 10)
  ) {
    cycleNoteAr =
      'إجماليات دورات التحصيل والمصاريف في Transactions مطابقة تماماً لمجموع البوالص المسوّاة في Cash Cycles.';
  } else {
    const parts: string[] = [];
    if (collectionGapVsPaid < -toleranceEgp) {
      parts.push(
        `دورات التحصيل (Cash Collection Cycle) في Transactions أقل من مجموع COD المدفوع في Cash Cycles بـ ${Math.abs(collectionGapVsPaid).toLocaleString()} ج.م`
      );
    } else if (collectionGapVsPaid > toleranceEgp) {
      parts.push(
        `Transactions يشمل تحصيلات أعلى من شيت Cash Cycles بـ +${collectionGapVsPaid.toLocaleString()} ج.م (قد يغطي Transactions فترة زمنية أوسع)`
      );
    }
    if (feesGapVsPaid > toleranceEgp) {
      parts.push(
        `خصومات (Bosta Fees Cycle) في Transactions أعلى من مجموع مصاريف Cash Cycles بـ +${feesGapVsPaid.toLocaleString()} ج.م`
      );
    } else if (feesGapVsPaid < -toleranceEgp) {
      parts.push(
        `مصاريف Cash Cycles أعلى من Bosta Fees Cycle في Transactions بـ ${Math.abs(feesGapVsPaid).toLocaleString()} ج.م`
      );
    }
    cycleNoteAr = parts.join(' · ');
  }

  const cycleTotalsComparison: CycleTotalsReconciliation = {
    hasBothSheets: hasBothCycleSheets,
    txCollectionCyclesTotal: txCollectionCyclesRounded,
    txFeesCyclesTotal: txFeesCyclesRounded,
    txNetCyclesTotal: txNetCyclesRounded,
    sheetsAllCodTotal,
    sheetsAllFeesTotal,
    sheetsAllNetTotal,
    sheetsPaidCodTotal,
    sheetsPaidFeesTotal,
    sheetsPaidNetTotal,
    collectionGapVsPaid,
    feesGapVsPaid,
    netCycleGapVsPaid,
    txDateRange,
    cyclesDateRange,
    noteAr: cycleNoteAr
  };

  // Aggregate forensic counters
  const shortCashoutEntries = cashoutAudits.filter(c => c.verdict === 'short_cashout_deficit');
  const shortCashoutDeficitTotal = round2(
    shortCashoutEntries.reduce((s, c) => s + Math.abs(c.unexplainedVariance), 0)
  );
  const verifiedCashoutCount = cashoutAudits.filter(c => c.verdict === 'verified_exact').length;
  const carryOverExplainedCount = cashoutAudits.filter(
    c => c.verdict === 'explained_by_carryover'
  ).length;

  const truePhantomOrders = phantomCashoutOrders.filter(p => p.status === 'phantom_missing_in_tx');
  const phantomCashoutUniqueIds = Array.from(new Set(truePhantomOrders.map(p => p.sheetCashoutId)));
  const phantomCashoutAmount = round2(
    truePhantomOrders.reduce((s, p) => s + Math.max(0, p.sheetNetPayout), 0)
  );
  const outsideTxRangeCount = phantomCashoutOrders.filter(
    p => p.status === 'outside_tx_date_range'
  ).length;

  const dvcShortfalls = deliveriesVsCyclesMismatches.filter(
    m =>
      m.mismatchKind === 'cod_short_in_cycles' ||
      m.mismatchKind === 'cod_zero_in_cycles' ||
      m.mismatchKind === 'delivered_missing_in_cycles'
  );
  const deliveriesCyclesShortfallAmount = round2(
    dvcShortfalls.reduce((s, m) => s + Math.max(0, m.codDifference), 0)
  );

  const bankMatchedEntries = cashoutAudits.filter(c => c.bankMatchStatus === 'bank_matched_exact');
  const bankShortEntries = cashoutAudits.filter(c => c.bankMatchStatus === 'bank_short_deposit');
  const bankMissingEntries = cashoutAudits.filter(
    c => c.bankMatchStatus === 'bank_missing_deposit' || c.bankMatchStatus === 'bank_rejected_advice'
  );
  const bankOutsideRangeCount = cashoutAudits.filter(
    c => c.bankMatchStatus === 'bank_outside_range'
  ).length;
  const bankRejectedCount = cashoutAudits.filter(
    c => c.bankMatchStatus === 'bank_rejected_advice'
  ).length;
  const bankIbanMismatchCount = bankRows.filter(b => b.ibanMismatch).length;
  const bankDuplicateRefCount = bankRows.filter(b => b.isDuplicateRef).length;

  const bankMatchedAmount = round2(
    bankMatchedEntries.reduce((s, c) => s + (c.bankMatchedAmount ?? c.cashoutAmount), 0)
  );
  const bankShortAmount = round2(
    bankShortEntries.reduce((s, c) => s + Math.abs(c.bankDepositDiff ?? 0), 0)
  );
  const bankMissingAmount = round2(
    bankMissingEntries.reduce((s, c) => s + c.cashoutAmount, 0)
  );

  const cashoutForensicSummary: CashoutForensicSummary = {
    cashoutAudits,
    phantomCashoutOrders,
    deliveriesVsCyclesMismatches,
    cycleTotalsComparison,
    hasBankStatementSheet,
    bankDateRange,
    txDateRange,
    bankRows,
    bankSuggestedMatches,
    bankRejectedCount,
    bankIbanMismatchCount,
    bankDuplicateRefCount,
    shortCashoutCount: shortCashoutEntries.length,
    shortCashoutDeficitTotal,
    verifiedCashoutCount,
    carryOverExplainedCount,
    phantomCashoutCount: truePhantomOrders.length,
    phantomCashoutUniqueIds,
    phantomCashoutAmount,
    outsideTxRangeCount,
    deliveriesCyclesMismatchCount: dvcShortfalls.length,
    deliveriesCyclesShortfallAmount,
    bankMatchedCount: bankMatchedEntries.length,
    bankMatchedAmount,
    bankShortCount: bankShortEntries.length,
    bankShortAmount,
    bankMissingCount: bankMissingEntries.length,
    bankMissingAmount,
    bankOutsideRangeCount
  };

  return {
    matchWithStoreOrders,
    availableSheetBrands,
    sheetRows: filteredSheetRows,
    matchedReady,
    collectedUntransferred,
    notCollectedCustomer,
    inTransitInSheet,
    shortPaid,
    overPaid,
    duplicates,
    notFound,
    uncollectedDelivered,
    inTransitOverdue,
    missingCompensations,
    feeAnomalies,
    stuckReturns,
    onlineAndFlexAlerts,
    zeroAttemptReturns,
    internalFraudAlerts,
    exchangeAudits,
    customerRiskAlerts,
    transactionsSummary,
    compensationsSummary,
    pickupRequestsSummary,
    pickupFeeAudits,
    bostaCreditsSummary,
    payoutSlaSummary,
    deliverySlaSummary,
    cashoutForensicSummary,
    healthyInTransitCount,
    alreadySettledCount,
    totals: {
      uncollectedDeliveredAmount:
        Math.round(
          uncollectedDelivered.reduce((s, i) => s + i.expectation.expectedNetPayout, 0) * 100
        ) / 100,
      collectedUntransferredAmount:
        Math.round(collectedUntransferred.reduce((s, i) => s + i.sheetNetPayout, 0) * 100) / 100,
      collectedUntransferredGross:
        Math.round(collectedUntransferred.reduce((s, i) => s + i.sheetGrossAmount, 0) * 100) / 100,
      inTransitOverdueAmount:
        Math.round(
          inTransitOverdue.reduce((s, i) => s + i.expectation.expectedNetPayout, 0) * 100
        ) / 100,
      shortPaidDeficitAmount:
        Math.round(shortPaid.reduce((s, i) => s + Math.abs(i.netVariance), 0) * 100) / 100,
      overPaidSurplusAmount:
        Math.round(overPaid.reduce((s, i) => s + Math.max(0, i.netVariance), 0) * 100) / 100,
      matchedReadyNetAmount:
        Math.round(matchedReady.reduce((s, i) => s + i.sheetNetPayout, 0) * 100) / 100,
      matchedReadyExpectedNet:
        Math.round(
          matchedReady.reduce((s, i) => s + (i.expectation?.expectedNetPayout || 0), 0) * 100
        ) / 100,
      totalSheetNetAmount:
        Math.round(filteredSheetRows.reduce((s, i) => s + i.sheetNetPayout, 0) * 100) / 100,
      returnedFeesDeducted,
      returnedInsuranceCount,
      returnedInsuranceWithVat,
      returnedOpeningCount,
      returnedOpeningWithVat,
      returnedUntouchedOpeningCount,
      returnedUntouchedOpeningWithVat,
      forbiddenOpenFeeCount,
      forbiddenOpenFeeWithVat,
      returnedConfirmedToWarehouseCount,
      returnedNotInWarehouseCount,
      returnedStockNotRestoredCount,
      zeroCodDeliveredCount,
      missingCompensationsAmount:
        Math.round(missingCompensations.reduce((s, i) => s + i.estimatedValue, 0) * 100) / 100,
      underCompensatedCount: compensationsSummary.underCompensatedCount,
      underCompensatedShortfallAmount: compensationsSummary.underCompensatedShortfallAmount,
      totalFeeOverchargeAmount: netFeeOverchargeAmount,
      grossFeeOverchargeAmount,
      compensatedInCreditsFeeAmount,
      uncompensatedRateSizeOverchargeAmount: bostaCreditsSummary.uncompensatedRateSizeAnomaliesAmount,
      stuckReturnsValueAmount:
        Math.round(stuckReturns.reduce((s, i) => s + i.codAmount, 0) * 100) / 100,
      onlineAndFlexAmount:
        Math.round(
          onlineAndFlexAlerts.reduce(
            (s, i) => s + i.onlinePaymentAmount + i.depositAmount + i.flexShipValue,
            0
          ) * 100
        ) / 100,
      zeroAttemptFeesAmount:
        Math.round(zeroAttemptReturns.reduce((s, i) => s + i.shippingFeesDeducted, 0) * 100) / 100,
      internalFraudRiskAmount:
        Math.round(internalFraudAlerts.reduce((s, i) => s + i.financialRiskAmount, 0) * 100) / 100,
      productPriceAnomalyCount,
      productPriceAnomalyAmount,
      exchangeIssueCount,
      exchangeRiskAmount,
      customerRiskBurnedFees:
        Math.round(customerRiskAlerts.reduce((s, i) => s + i.totalReturnedFees, 0) * 100) / 100,
      wrongfulPickupFeeAmount,
      wrongfulPickupFeeCount: wrongfulPickupFeeEntries.length,
      crossBrandSwapCount: filteredCrossBrandSwaps.length,
      crossBrandSwappedReturnsCount,
      undocumentedWalletCompCount: transactionsSummary.undocumentedWalletCompCount,
      undocumentedWalletCompAmount: transactionsSummary.undocumentedWalletCompAmount,
      delayedPayoutsCount: payoutSlaSummary.delayedCount,
      avgPayoutLagDays: payoutSlaSummary.avgLagDays,
      cashoutShortfallCount: shortCashoutEntries.length,
      cashoutShortfallAmount: shortCashoutDeficitTotal,
      phantomCashoutCount: truePhantomOrders.length,
      phantomCashoutAmount,
      deliveriesCyclesMismatchCount: dvcShortfalls.length,
      deliveriesCyclesShortfallAmount,
      bankMissingDepositCount: bankMissingEntries.length,
      bankMissingDepositAmount: bankMissingAmount,
      bankShortDepositCount: bankShortEntries.length,
      bankShortDepositAmount: bankShortAmount
    }
  };
}

export function exportCodClaimWorkbook(result: TwoWayCodAuditResult, storeName: string) {
  const wb = XLSX.utils.book_new();

  const summarySheet = XLSX.utils.json_to_sheet([
    {
      'البند المالي': 'شحنات حصلتها بوسطة ولم تحولها (Not Paid / بدون Cash-out ID)',
      'العدد': result.collectedUntransferred.length,
      'الإجمالي (ج.م)': result.totals.collectedUntransferredAmount
    },
    {
      'البند المالي': 'أوردرات مسلّمة بالطلبات لم تظهر بأي شيت أو دفعة',
      'العدد': result.uncollectedDelivered.length,
      'الإجمالي (ج.م)': result.totals.uncollectedDeliveredAmount
    },
    {
      'البند المالي': 'عجز في التحويلات بالشيت (ناقص فلوس)',
      'العدد': result.shortPaid.length,
      'الإجمالي (ج.م)': result.totals.shortPaidDeficitAmount
    },
    {
      'البند المالي': 'شحنات في الطريق متجاوزة المهلة',
      'العدد': result.inTransitOverdue.length,
      'الإجمالي (ج.م)': result.totals.inTransitOverdueAmount
    },
    {
      'البند المالي': 'شحنات مطابقة ومثبت تحويلها وجاهزة للاعتماد',
      'العدد': result.matchedReady.length,
      'الإجمالي (ج.م)': result.totals.matchedReadyNetAmount
    },
    {
      'البند المالي': 'مرتجعات وفشل تحصيل (إجمالي رسوم الشحن المخصومة)',
      'العدد': result.notCollectedCustomer.length,
      'الإجمالي (ج.م)': result.totals.returnedFeesDeducted
    },
    {
      'البند المالي': 'شحنات قيد التشغيل بالشيت (Ready / Warehouse / Picked Up)',
      'العدد': result.inTransitInSheet.length,
      'الإجمالي (ج.م)': result.inTransitInSheet.reduce((s, r) => s + r.sheetGrossAmount, 0)
    }
  ]);
  XLSX.utils.book_append_sheet(wb, summarySheet, 'الملخص التنفيذي');

  const untransferredRows = result.collectedUntransferred.map(item => ({
    'رقم التتبع / البوليصة': item.trackingKey,
    'رقم الأوردر بالمتجر': item.matchedOrder?.orderNumber || item.businessRefKey || '-',
    'العميل': item.matchedOrder?.customerName || item.customerName || '-',
    'الهاتف': item.phoneRaw || item.matchedOrder?.customerPhone || '-',
    'البراند / المتجر': item.brandName || '-',
    'المحافظة / المدينة': item.dropoffCity || '-',
    'شركة الشحن': item.matchedOrder?.shippingCompany || 'بوسطة',
    'حالة الشحنة بالشيت': item.sheetStatus || '-',
    'تاريخ التسليم': item.sheetDeliveredAt || item.sheetDate || '-',
    'حالة الدفع (Payment Status)': item.sheetPaymentStatus || 'Not Paid',
    'رقم التحويل (Cash-out ID)': item.sheetCashoutId || 'N/A',
    'قيمة التحصيل (COD)': item.sheetGrossAmount,
    'مصاريف الشحن': item.sheetFeesAmount,
    'الصافي المستحق للتحويل (ج.م)': item.sheetNetPayout,
    'التشخيص': item.reasonSummary
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      untransferredRows.length ? untransferredRows : [{ 'ملاحظة': 'لا توجد شحنات متحصلة بدون تحويل في الشيتات' }]
    ),
    'متحصل ولم يحول'
  );

  const uncollectedRows = result.uncollectedDelivered.map(item => ({
    'رقم الأوردر': item.order.orderNumber,
    'رقم البوليصة': item.trackingDisplay,
    'شركة الشحن': item.order.shippingCompany || '-',
    'العميل': item.order.customerName,
    'الهاتف': item.order.customerPhone,
    'تاريخ الطلب': item.order.date,
    'أيام التأخير': item.daysElapsed,
    'إجمالي التحصيل المتوقع': item.expectation.expectedGrossCod,
    'مصاريف الشحن المتوقعة': item.expectation.expectedCarrierFees,
    'صافي المستحق للتحويل (ج.م)': item.expectation.expectedNetPayout,
    'حالة النظام': item.order.status
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      uncollectedRows.length ? uncollectedRows : [{ 'ملاحظة': 'لا توجد أوردرات مسلّمة مفقودة من الشيتات' }]
    ),
    'مسلمة لم تظهر بالشيت'
  );

  const discrepancyRows = [...result.shortPaid, ...result.overPaid].map(item => ({
    'رقم البوليصة بالشيت': item.trackingKey,
    'رقم الأوردر بالمتجر': item.matchedOrder?.orderNumber || item.businessRefKey || '-',
    'العميل': item.matchedOrder?.customerName || item.customerName || '-',
    'البراند': item.brandName || '-',
    'اسم الملف': item.fileName,
    'إجمالي الشيت': item.sheetGrossAmount,
    'مصاريف الشيت': item.sheetFeesAmount,
    'صافي المحول بالشيت': item.sheetNetPayout,
    'صافي المستحق بالمتجر': item.expectation?.expectedNetPayout || 0,
    'الفرق (ج.م)': item.netVariance,
    'تفاصيل الفحص': item.reasonSummary
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      discrepancyRows.length ? discrepancyRows : [{ 'ملاحظة': 'لا توجد فروقات مالية' }]
    ),
    'عجز وفروقات الشيت'
  );

  const returnedRows = result.notCollectedCustomer.map(item => ({
    'رقم البوليصة': item.trackingKey,
    'العميل': item.matchedOrder?.customerName || item.customerName || '-',
    'البراند': item.brandName || '-',
    'المدينة': item.dropoffCity || '-',
    'الحالة': item.sheetStatus || '-',
    'حالة عودة المنتج لمخزنك':
      item.warehouseReturnStatus === 'returned_to_merchant_confirmed'
        ? 'رجع لمخزنك (بتأكيد بوسطة)'
        : item.warehouseReturnStatus === 'returned_stock_not_restored'
        ? 'رجع ببوسطة ولم يُردّ لمخزون النظام!'
        : item.warehouseReturnStatus === 'still_at_bosta_hub'
        ? 'مازال في بوسطة — لم يرجع لمخزنك'
        : item.warehouseReturnStatus === 'canceled_before_pickup'
        ? 'ملغي قبل الاستلام (بالمخزن)'
        : 'بدون إثبات تسليم للراسل',
    'محاولات الإرجاع / ملاحظات المخزن': item.warehouseReturnNote || '-',
    'سبب الرفض / التأخير': item.exceptionReason || '-',
    'كود التسوية': item.sheetCashoutId || '-',
    'رسوم الشحن': item.feeBreakdown?.shippingFees ?? item.sheetFeesAmount,
    'التأمين': item.feeBreakdown?.insuranceFees ?? 0,
    'فتح الشحنة': item.feeBreakdown?.openingPackageFees ?? 0,
    'الضريبة (VAT)': item.feeBreakdown?.vat ?? 0,
    'Flex Ship مسترد': item.feeBreakdown?.flexShipAmount ?? item.flexShipValue ?? 0,
    'إجمالي الرسوم': item.sheetFeesAmount,
    'الصافي المخصوم (ج.م)': item.sheetNetPayout
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(returnedRows.length ? returnedRows : [{ 'ملاحظة': 'لا توجد مرتجعات' }]),
    'مرتجعات وخصوماتها'
  );

  if (result.transactionsSummary.hasTransactionsSheet && result.transactionsSummary.ledgerRows.length > 0) {
    const ledgerExportRows = result.transactionsSummary.ledgerRows.map(tx => ({
      'معرف الحركة (Transactions ID)': tx.transactionId,
      'التاريخ': tx.date || '-',
      'التصنيف (Category)': tx.category,
      'البيان بالعربي': tx.categoryAr,
      'القيمة (ج.م)': tx.amount,
      'الرصيد بعد الحركة (Balance)': tx.balance ?? '-',
      'كود التحويل (Cashout ID)': tx.cashoutId || '-',
      'تاريخ التحويل': tx.cashoutDate || '-',
      'مبلغ التحويل (ج.م)': tx.cashoutAmount ?? '-'
    }));
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(ledgerExportRows),
      'سجل Transactions النظيف'
    );
  }

  if (result.compensationsSummary.hasCompensationsSheet && result.compensationsSummary.entries.length > 0) {
    const compExportRows = result.compensationsSummary.entries.map(c => ({
      'رقم البوليصة (Order ID)': c.orderId,
      'رقم التعويض (Compensation ID)': c.compensationId,
      'العميل': c.matchedOrder?.customerName || c.customerName || '-',
      'الهاتف': c.customerPhone || '-',
      'البراند': c.brandName || '-',
      'نوع الشحنة (Order Type)': c.orderType,
      'كود الحالة': c.orderStatusLabel,
      'التحقق من رجوع البضاعة (Deliveries)':
        c.compAuditVerdict === 'returned_to_warehouse_shipping_refund'
          ? `رجع لمخزنك بتأكيد بوسطة (${c.deliveriesReturnedAt || 'Returned to origin'} · ${c.deliveriesReturnAttempts || 1} محاولة)`
          : c.compAuditVerdict === 'rto_status_shipping_refund_outside_deliveries'
          ? 'RTO (46) — خارج مدى Deliveries المرفوع (تحقق من الجرد)'
          : c.compAuditVerdict === 'true_under_compensated'
          ? 'غير راجع لمخزنك — عجز تعويض!'
          : c.deliveriesState || '-',
      'المنتج (Package Description)': c.packageDescription || '-',
      'من / إلى': `${c.pickupCity || '-'} → ${c.dropoffCity || '-'}`,
      'تاريخ التعويض': c.compensationDate || '-',
      'كود التحويل (Cash-out ID)': c.cashoutId || 'غير محول بعد',
      'قيمة التعويض (ج.م)': c.compensationAmount,
      'سبب وتحليل تعويض الشحن': c.shippingRefundBreakdownAr || c.underCompReasonAr || '-'
    }));
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(compExportRows),
      'جدول التعويضات (Compensations)'
    );
  }

  if (result.missingCompensations.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.missingCompensations.map(m => ({
          'رقم البوليصة': m.trackingKey,
          'العميل': m.customerName || '-',
          'البراند': m.brandName || '-',
          'الحالة': m.sheetStatus,
          'نوع التنبيه': m.alertKind === 'under_compensated' ? 'تعويض منقوص (أقل من قيمة البضاعة)' : 'مفقود/تالف بدون تعويض',
          'التعويض المدفوع فعلاً (ج.م)': m.paidCompensationAmount ?? 0,
          'سبب الاستثناء': m.exceptionReason || '-',
          'صافي المطالبة المستحقة (ج.م)': m.estimatedValue,
          'التشخيص': m.reasonSummary
        }))
      ),
      'تعويضات مفقودة ومنقوصة'
    );
  }

  if (result.feeAnomalies.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.feeAnomalies.map(f => ({
          'رقم البوليصة': f.trackingKey,
          'البراند': f.brandName || '-',
          'المحافظة / نطاق التسعير': `${f.dropoffCity || '-'}${f.zoneLabelAr ? ` (${f.zoneLabelAr})` : ''}`,
          'المنتج': f.packageDescription || '-',
          'حجم الطرد بالشيت': f.packageSize || '-',
          'الحجم المعتاد للمنتج': f.dominantProductSize || '-',
          'نوع الخدمة': f.serviceLabelAr || f.orderType || '-',
          'الحالة': f.sheetStatus,
          'سبب الاستثناء (Deliveries)': f.exceptionReason || '-',
          'محاولات التسليم للعميل': f.forwardAttempts ?? '-',
          'ملاحظات البوليصة (Notes)': f.orderNotes || '-',
          'حظر المعاينة (Notes vs Opening)': f.isForbiddenOpenFeeAnomaly ? 'نعم — خصم فتح رغم منع المعاينة' : 'لا',
          'الشحن الأساسي بالشيت': f.shippingFees,
          'الشحن المتوقع بالخطة': f.expectedBaseShippingFee ?? '-',
          'شحن الحجم العادي بالخطة': f.expectedNormalSizeShippingFee ?? '-',
          'التأمين': f.insuranceFees,
          'فتح الشحنة': f.openingPackageFees,
          'الضريبة (14%)': f.vat,
          'إجمالي الرسوم بالشيت': f.sheetFeesAmount,
          'إجمالي فرق الرسوم (شامل الضريبة)': f.overchargeEstimate,
          'حالة التعويض في محفظة النقاط (Bosta Credits)': f.compensatedInCredits
            ? `تم التعويض بقسيمة #${f.creditVoucherTxId} (+${f.creditVoucherAmount} ج.م)`
            : 'لم يُعوض — مستحق المطالبة',
          'الصافي المتبقي للمطالبة (ج.م)': f.netUncompensatedOvercharge,
          'تفاصيل المخالفة': f.anomalyTags.join(' + ')
        }))
      ),
      'مصاريف شحن ومقاسات زائدة'
    );
  }

  if (result.stuckReturns.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.stuckReturns.map(s => ({
          'رقم البوليصة': s.trackingKey,
          'العميل': s.customerName || '-',
          'الهاتف': s.customerPhone || '-',
          'البراند': s.brandName || '-',
          'المحطة الحالية (Hub)': s.currentHub || '-',
          'تاريخ الإرجاع المتوقع': s.expectedReturnDate || '-',
          'أيام التأخير': s.daysOverdue,
          'قيمة الشحنة (COD)': s.codAmount,
          'التشخيص': s.reasonSummary
        }))
      ),
      'مرتجعات محتجزة بالفروع'
    );
  }

  if (result.onlineAndFlexAlerts.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.onlineAndFlexAlerts.map(o => ({
          'رقم البوليصة': o.trackingKey,
          'البراند': o.brandName || '-',
          'الحالة': o.sheetStatus,
          'دفع أونلاين': o.onlinePaymentAmount,
          'مقدم/عربون': o.depositAmount,
          'FlexShip': o.flexShipValue,
          'حالة دفع FlexShip': o.flexShipPaid === false ? 'FALSE' : o.flexShipPaid ? 'TRUE' : '-',
          'صافي الشيت': o.sheetNetPayout,
          'التشخيص': o.reasonSummary
        }))
      ),
      'أونلاين و FlexShip'
    );
  }

  if (result.pickupRequestsSummary.hasPickupSheet && result.pickupRequestsSummary.entries.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.pickupRequestsSummary.entries.map(p => ({
          'رقم البيك أب (Pickup ID)': p.pickupId,
          'التاريخ': p.scheduledDate || p.creationDate || '-',
          'فئة الحساب (Tier)': p.businessTier || '-',
          'البراند': p.brandName || '-',
          'المندوب': p.starName || '-',
          'الفرع': p.hubName || '-',
          'كود المنطقة (District)': p.firstMileDistrictCode || '-',
          'نوع الطرود': p.parcelType || '-',
          'أول بيك أب (First Pickup)': p.isFirstPickup ? 'نعم (معفى)' : 'لا',
          'إعادة الجدولة / التأخير': p.isRescheduledOrDelayed
            ? `${p.noOfSchedulings || 'مؤجل'}${p.pickupDelayDays ? ` (${p.pickupDelayDays} يوم)` : ''}`
            : p.noOfSchedulings || '-',
          'الحالة': p.status,
          'المطلوب': p.requestedCount,
          'المسحوب (Picked Up)': p.pickedUpCount,
          'المسجل مستلم (Received)': p.receivedCount ?? '-',
          'المؤكد من التاجر (Confirmed)': p.confirmedCount ?? '-',
          'فارق الاستلام': p.variancePickedVsReceived,
          'فارق تأكيد التاجر': p.variancePickedVsConfirmed ?? 0,
          'تبديل براند/مخزن': p.isCrossBrandSwapped ? 'نعم — تبديل مخزن/براند!' : 'لا',
          'التشخيص': p.reasonSummary
        }))
      ),
      'طلبات البيك أب'
    );
  }

  if (result.pickupRequestsSummary.crossBrandSwaps.length > 0) {
    const swapReturnRows = result.pickupRequestsSummary.crossBrandSwaps.flatMap(sw =>
      sw.affectedReturnedShipments.length > 0
        ? sw.affectedReturnedShipments.map(ret => ({
            'التاريخ': sw.date,
            'نوع التداخل': sw.kind === 'paired_two_way_swap' ? 'تبديل متبادل بين مخزنين' : 'تداخل براند ببيك أب واحد',
            'رقم البيك أب': sw.partnerPickupId ? `${sw.pickupId} ↔ ${sw.partnerPickupId}` : sw.pickupId,
            'رقم البوليصة': ret.trackingKey,
            'البراند الفعلي للشحنة': ret.actualBrandName,
            'المنتج': ret.packageDescription || '-',
            'العميل': ret.customerName || '-',
            'المدينة': ret.dropoffCity || '-',
            'الحالة التشغيلية': ret.deliveryState,
            'رجعت لمخزن (خطأ)': `${ret.routedReturnWarehouse}${ret.routedReturnContact ? ` (${ret.routedReturnContact})` : ''}`,
            'المفروض ترجع لمخزن': `${ret.expectedReturnWarehouse}${ret.expectedReturnContact ? ` (${ret.expectedReturnContact})` : ''}`
          }))
        : [
            {
              'التاريخ': sw.date,
              'نوع التداخل': sw.kind === 'paired_two_way_swap' ? 'تبديل متبادل بين مخزنين' : 'تداخل براند ببيك أب واحد',
              'رقم البيك أب': sw.partnerPickupId ? `${sw.pickupId} ↔ ${sw.partnerPickupId}` : sw.pickupId,
              'رقم البوليصة': sw.sampleTrackingNumber || '-',
              'البراند الفعلي للشحنة': sw.actualShipmentsBrand,
              'المنتج': '-',
              'العميل': '-',
              'المدينة': '-',
              'الحالة التشغيلية': 'تداخل في الحساب/العينة',
              'رجعت لمخزن (خطأ)': sw.warehouseAddress,
              'المفروض ترجع لمخزن': sw.partnerWarehouseAddress || '-',
              'ملاحظات': sw.reasonSummary
            }
          ]
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(swapReturnRows),
      'تبديل البيك أب والمرتجعات'
    );
  }

  if (result.bostaCreditsSummary.hasCreditsSheet && result.bostaCreditsSummary.entries.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.bostaCreditsSummary.entries.map(c => ({
          'معرف الحركة (Transaction ID)': c.transactionId,
          'التاريخ': c.date || '-',
          'التصنيف بالعربي': c.categoryAr,
          'التصنيف الأصلي': c.category,
          'البصمة وتفسير الحركة': c.inferredReasonAr || '-',
          'حالة الربط بالشحنات':
            c.matchStatus === 'matched_by_tracking'
              ? `مربوط مباشرة ببوليصة ${c.matchedAnomalyTrackingKey}`
              : c.matchStatus === 'matched_by_fingerprint'
              ? `مربوط بالبصمة السعرية ببوليصة ${c.matchedAnomalyTrackingKey}`
              : c.matchStatus === 'matched_in_deliveries_earlier_cycle'
              ? `مربوط ببوليصة ${c.matchedAnomalyTrackingKey} (شيت الشحنات - دورة سابقة)`
              : c.matchStatus === 'ambiguous_pool_needs_binding'
              ? `متطابق ضمنياً بالقيمة مع أكثر من بوليصة مرشحة (${(c.candidateTrackingKeys || []).join(', ')})`
              : c.matchStatus === 'surplus_unmatched_voucher'
              ? 'قسيمة تعويض إضافية / تخص دورة سابقة غير مرفوعة'
              : `خصم مسحوب (${c.trackingNumber || '-'})`,
          'البوليصة المقابلة': c.matchedAnomalyTrackingKey || c.trackingNumber || '-',
          'العميل / المنتج المقابل':
            [c.matchedAnomalyCustomerName, c.matchedAnomalyProduct, c.matchedAnomalyZone].filter(Boolean).join(' · ') || '-',
          'القيمة (ج.م)': c.amount,
          'ما يعادله قبل الضريبة (÷1.14)': c.preVatEquivalent ?? '-',
          'الرصيد بعد الحركة (ج.م)': c.balance ?? '-'
        }))
      ),
      'محفظة رصيد بوسطة Credits'
    );
  }

  if (result.transactionsSummary.walletCompensations.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.transactionsSummary.walletCompensations.map(w => ({
          'معرف الحركة (Transactions ID)': w.transactionId,
          'التاريخ': w.date || '-',
          'التصنيف': w.categoryAr,
          'القيمة بالمحفظة (ج.م)': w.amount,
          'ما يعادله قبل 14% ض.ق.م': w.preVatEquivalent,
          'كود التحويل (Cashout ID)': w.cashoutId || '-',
          'التوثيق بجدول Compensations':
            w.auditStatus === 'documented_in_comp_sheet'
              ? `موثق (بوليصة ${w.matchedCompensationOrderId})`
              : w.auditStatus === 'undocumented_in_comp_sheet'
              ? 'غير موثق في جدول Compensations'
              : w.categoryAr,
          'التشخيص': w.inferredNoteAr
        }))
      ),
      'تعويضات المحفظة النقدية'
    );
  }

  if (result.internalFraudAlerts.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.internalFraudAlerts.map(f => ({
          'رقم البوليصة': f.trackingKey,
          'بوليصة ثانية (إن وجدت)': f.secondaryTrackingKey || '-',
          'رقم الأوردر': f.orderNumber || '-',
          'العميل': f.customerName || '-',
          'الهاتف': f.customerPhone || '-',
          'حالة المتجر': f.storeStatus || '-',
          'حالة بوسطة': f.bostaStatus || '-',
          'القيمة المرجعية / المتجر': f.storeAmount,
          'قيمة بوسطة': f.bostaAmount,
          'نسبة الانخفاض %': f.priceDropPercent ? `${f.priceDropPercent}%` : '-',
          'مصدر المقارنة': f.referenceSourceLabel || '-',
          'الخطر المالي (ج.م)': f.financialRiskAmount,
          'التشخيص': f.reasonSummary
        }))
      ),
      'كاشف التلاعب وشذوذ الأسعار'
    );
  }

  if (result.zeroAttemptReturns.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.zeroAttemptReturns.map(z => ({
          'رقم البوليصة': z.trackingKey,
          'العميل': z.customerName || '-',
          'المدينة': z.dropoffCity || '-',
          'الحالة': z.sheetStatus,
          'محاولات التوصيل للعميل': z.forwardAttempts,
          'إجمالي المحاولات': z.totalAttempts,
          'رسوم الشحن المخصومة (ج.م)': z.shippingFeesDeducted,
          'التشخيص': z.reasonSummary
        }))
      ),
      'مرتجعات بدون محاولات'
    );
  }

  if (result.customerRiskAlerts.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.customerRiskAlerts.map(r => ({
          'رقم الهاتف': r.phone,
          'الأسماء المسجلة': r.customerNames.join(' / ') || '-',
          'المدن': r.cities.join(' / ') || '-',
          'إجمالي الطلبات': r.totalOrders,
          'المستلم': r.deliveredCount,
          'المرتجع': r.returnedCount,
          'نسبة الرفض %': r.returnRatePercent,
          'مصاريف شحن مهدرة (ج.م)': r.totalReturnedFees,
          'أرقام بوالص عينة': r.sampleTrackingKeys.join(', ')
        }))
      ),
      'العملاء الخطِرين (مرتجعات)'
    );
  }

  if (result.pickupFeeAudits.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.pickupFeeAudits.map(a => ({
          'معرف حركة الخصم (Transactions ID)': a.transactionId,
          'تاريخ الخصم': a.txDate || '-',
          'قيمة الخصم (ج.م)': -a.feeAmount,
          'كود التحويل (Cashout ID)': a.cashoutId || '-',
          'مصدر المطابقة':
            a.matchedSource === 'pickup_requests'
              ? 'شيت طلبات البيك أب'
              : a.matchedSource === 'deliveries_export'
              ? 'شيت الشحنات'
              : 'غير متوفر',
          'رقم البيك أب (Pickup ID)': a.matchedPickupIds.join(' / ') || '-',
          'عدد الشحنات المسحوبة': a.shipmentsPickedCount,
          'الحد المجاني المتفق عليه': a.minRequiredForFree,
          'الحكم':
            a.verdict === 'wrongful_deduction'
              ? 'خصم خاطئ مستحق الاسترداد'
              : a.verdict === 'valid_under_limit'
              ? 'خصم سليم (أقل من الحد المجاني)'
              : 'غير متحقق (ارفع شيت البيك أب)',
          'المبلغ المستحق استرداده (ج.م)': a.overchargeAmount,
          'التشخيص': a.reasonSummary
        }))
      ),
      'تدقيق خصومات البيك أب'
    );
  }

  if (result.transactionsSummary.walletGaps.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.transactionsSummary.walletGaps.map(g => ({
          'الملف': g.fileName,
          'الحركة الأقدم': g.olderTxId,
          'الحركة الأحدث': g.newerTxId,
          'الرصيد السابق': g.olderBalance,
          'قيمة الحركة': g.newerAmount,
          'الرصيد المتوقع': g.expectedNewBalance,
          'الرصيد الفعلي بالشيت': g.actualNewBalance,
          'الفارق (ج.م)': g.gapAmount,
          'التشخيص': g.reasonSummary
        }))
      ),
      'فجوات رصيد كشف الحساب'
    );
  }

  if (result.exchangeAudits.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.exchangeAudits.map(ex => ({
          'رقم البوليصة': ex.trackingKey,
          'نوع الشحنة': ex.orderType,
          'بوليصة مقابلة (إن وجدت)': ex.secondaryTrackingKey || '-',
          'نوع التنبيه':
            ex.oldItemStatusFlag === 'fee_overcharge'
              ? 'رسوم استبدال/جزئي زائدة عن تعريفة الخطة'
              : ex.oldItemStatusFlag === 'old_item_unreturned'
              ? ex.isPickAndChoose
                ? 'شحنة جزئي بها إشارة ارتجاع دون عودة للمخزن'
                : 'شحنة استبدال مسلّمة بدون إثبات رجوع الطرد القديم'
              : ex.oldItemStatusFlag === 'split_send_and_crp'
              ? 'استبدال مجزأ على بوليصتين (SEND + CRP)'
              : ex.isPickAndChoose
              ? 'تسليم جزئي سليم (استلم العميل كل الأصناف / أو ارتجع المرفوض)'
              : 'استبدال سليم ومطابق',
          'العميل': ex.customerName || '-',
          'الهاتف': ex.customerPhone || '-',
          'المدينة': ex.dropoffCity || '-',
          'الحالة': ex.sheetStatus || '-',
          'محاولات الإرجاع (Return Attempts)': ex.returnAttemptsCount ?? '-',
          'COD المحصل': ex.collectedCod ?? '-',
          'الشحن المخصوم': ex.shippingFees,
          'الشحن المتوقع بالخطة': ex.expectedExchangeFee ?? '-',
          'فرق الرسوم / المطالبة (ج.م)': ex.feeOvercharge,
          'التشخيص': ex.reasonSummary
        }))
      ),
      'تدقيق الاستبدال والجزئي'
    );
  }

  if (result.payoutSlaSummary.delayedRows.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.payoutSlaSummary.delayedRows.map(d => ({
          'رقم البوليصة': d.trackingKey,
          'العميل': d.customerName || '-',
          'النوع':
            d.statusFlag === 'skipped_out_of_order'
              ? 'تم تخطيها وتحويل شحنات أحدث قبلها'
              : d.statusFlag === 'unpaid_overdue'
              ? 'مسلّمة ومتأخرة بلا Cash-out ID'
              : 'تحويل متأخر عن المهلة SLA',
          'تاريخ التسليم': d.confirmedDate,
          'تاريخ التحويل (Paid At)': d.paidDate || 'غير محوّل بعد',
          'أيام التأخير': d.lagDays,
          'كود التحويل': d.cashoutId || '-',
          'صافي المبلغ (ج.م)': d.netAmount
        }))
      ),
      'تأخيرات التحويل (SLA)'
    );
  }

  if (result.deliverySlaSummary.hasDeliveriesSlaData && result.deliverySlaSummary.items.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.deliverySlaSummary.items.map(s => ({
          'رقم البوليصة': s.trackingKey,
          'العميل': s.customerName || '-',
          'البراند': s.brandName || '-',
          'المدينة': s.dropoffCity || '-',
          'الحالة التشغيلية': s.deliveryState,
          'التصنيف':
            s.slaCategory === 'returned_after_delay'
              ? 'ارتجع بعد تأخير التسليم'
              : s.slaCategory === 'overdue_active'
              ? 'شحنة جارية متجاوزة الموعد'
              : s.slaCategory === 'delivered_late'
              ? 'سُلّم متأخر عن الموعد'
              : 'تأخير بيك أب / تعليق',
          'الموعد المتوقع للتسليم (Expected)': s.expectedDeliveryDate || '-',
          'تاريخ الجدولة (Scheduled)': s.scheduledAt || '-',
          'تاريخ التسليم الفعلي': s.actualDeliveredAt || '-',
          'أيام تأخير التسليم': s.delayDays,
          'أيام تأخير البيك أب': s.pickupDelayDays,
          'مرات التعليق (On Hold)': s.onHoldTrials,
          'حالة الواتساب': s.whatsappStatus || '-',
          'الملاحظات (Notes)': s.notes || '-',
          'التشخيص': s.reasonSummary
        }))
      ),
      'تأخيرات التسليم والواتساب SLA'
    );
  }

  if (result.cashoutForensicSummary.cashoutAudits.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.cashoutForensicSummary.cashoutAudits.map(c => ({
          'رقم الدفعة (Cash-out ID)': c.cashoutId,
          'التاريخ': c.date || '-',
          'عدد البوالص المربوطة': c.linkedOrderCount,
          'صافي بوالص الشيت (ج.م)': c.linkedNetTotal,
          'تسويات وتعويضات الدفعة (ج.م)': c.linkedAdjustmentsTotal,
          'رسوم التحويل (ج.م)': c.transferFees,
          'الرصيد المرحّل السابق (ج.م)': c.priorCarryOverBalance ?? '-',
          'المستحق المتوقع (ج.م)': c.expectedFromOrdersNet,
          'المحوّل فعلياً بـ Transactions (ج.م)': c.cashoutAmount,
          'الفرق غير المفسّر (ج.م)': c.unexplainedVariance,
          'الحكم التدقيقي':
            c.verdict === 'short_cashout_deficit'
              ? 'عجز حقيقي في الدفعة'
              : c.verdict === 'verified_exact'
              ? 'مطابق 100%'
              : c.verdict === 'explained_by_carryover'
              ? 'مُفسّر بالرصيد المرحّل'
              : c.verdict === 'surplus_or_partial_cycles'
              ? 'فائض / بوالص ناقصة بالشيت'
              : 'بدون بوالص مربوطة',
          'البوالص المشتبه سقوطها':
            c.suspectedOmittedOrders.length > 0
              ? c.suspectedOmittedOrders
                  .map(s =>
                    s.matchType === 'pair_net'
                      ? `${s.trackingKey} + ${s.pairWithTrackingKey} (${s.pairCombinedNet} ج.م)`
                      : `${s.trackingKey} (${s.sheetNetPayout} ج.م)`
                  )
                  .join(' | ')
              : '-',
          'حالة كشف البنك':
            c.bankMatchStatus === 'bank_matched_exact'
              ? `دخل البنك (${c.bankMatchedAmount} ج.م يوم ${c.bankMatchedDate || '-'})`
              : c.bankMatchStatus === 'bank_short_deposit'
              ? `وصل البنك ناقصاً (${c.bankMatchedAmount} ج.م — عجز ${Math.abs(c.bankDepositDiff || 0)} ج.م)`
              : c.bankMatchStatus === 'bank_missing_deposit'
              ? 'لم يظهر إيداع مطابق بكشف البنك!'
              : c.bankMatchStatus === 'bank_outside_range'
              ? 'خارج فترة كشف البنك'
              : 'لم يُرفع كشف بنك',
          'التشخيص': c.reasonSummary
        }))
      ),
      'تدقيق دفعات التحويل والبنك'
    );
  }

  const truePhantoms = result.cashoutForensicSummary.phantomCashoutOrders.filter(
    p => p.status === 'phantom_missing_in_tx'
  );
  if (truePhantoms.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        truePhantoms.map(p => ({
          'رقم البوليصة': p.trackingKey,
          'العميل': p.customerName || '-',
          'البراند': p.brandName || '-',
          'كود التحويل الوهمي (Cash-out ID)': p.sheetCashoutId,
          'حالة الدفع بالشيت': p.sheetPaymentStatus,
          'تاريخ التحويل المزعوم': p.sheetPaidAt || p.sheetDeliveredAt || '-',
          'COD (ج.م)': p.sheetGrossAmount,
          'الصافي (ج.م)': p.sheetNetPayout,
          'التشخيص': p.reasonSummary
        }))
      ),
      'دفعات وهمية غير موجودة'
    );
  }

  if (result.cashoutForensicSummary.deliveriesVsCyclesMismatches.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        result.cashoutForensicSummary.deliveriesVsCyclesMismatches.map(m => ({
          'رقم البوليصة': m.trackingKey,
          'العميل': m.customerName || '-',
          'البراند': m.brandName || '-',
          'المدينة': m.dropoffCity || '-',
          'حالة Deliveries': m.deliveriesState,
          'تاريخ التسليم': m.deliveriesDate || '-',
          'حالة Cash Cycles': m.cyclesStatus,
          'COD في Deliveries (ج.م)': m.deliveriesCod,
          'COD في Cash Cycles (ج.م)': m.cyclesCod,
          'فرق التحصيل (ج.م)': m.codDifference,
          'كود التحويل': m.cyclesCashoutId || '-',
          'التشخيص': m.reasonSummary
        }))
      ),
      'تضارب Deliveries و Cycles'
    );
  }

  const safeName = (storeName || 'store').replace(/[^\w\u0600-\u06FF-]/g, '_');
  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `مطالبة_تحصيل_COD_${safeName}_${dateStamp}.xlsx`);
}

export function buildWhatsappClaimMessage(
  result: TwoWayCodAuditResult,
  storeName: string,
  carrierFilter: string
): string {
  const lines: string[] = [];
  const carrierLabel = carrierFilter === 'all' ? 'شركة الشحن' : carrierFilter;
  lines.push(`السلام عليكم، طلب مراجعة وتحصيل مستحقات: *${storeName}* (${carrierLabel})`);
  lines.push('');

  if (result.collectedUntransferred.length > 0) {
    lines.push(
      `⚠️ *شحنات تم تسليمها وتحصيل الكاش ولم ينزل لها Cash-out ID (${result.collectedUntransferred.length} شحنة — صافي ${result.totals.collectedUntransferredAmount.toLocaleString()} ج.م):*`
    );
    result.collectedUntransferred.slice(0, 20).forEach((item, i) => {
      lines.push(
        `${i + 1}) بوليصة: ${item.trackingKey} | COD: ${item.sheetGrossAmount.toLocaleString()} ج.م | صافي: ${item.sheetNetPayout.toLocaleString()} ج.م (${item.sheetPaymentStatus || 'Not Paid'})`
      );
    });
    lines.push('');
  }

  if (result.uncollectedDelivered.length > 0) {
    lines.push(
      `🚨 *أوردرات مسلّمة بالنظام ولم تظهر في كشف التحويل (${result.uncollectedDelivered.length} أوردر — إجمالي صافي ${result.totals.uncollectedDeliveredAmount.toLocaleString()} ج.م):*`
    );
    result.uncollectedDelivered.slice(0, 20).forEach((item, i) => {
      lines.push(
        `${i + 1}) بوليصة: ${item.trackingDisplay} | أوردر: ${item.order.orderNumber} | منذ ${item.daysElapsed} يوم | صافي: ${item.expectation.expectedNetPayout.toLocaleString()} ج.م`
      );
    });
    lines.push('');
  }

  if (result.shortPaid.length > 0) {
    lines.push(
      `📉 *بوالص بها عجز/خصم زائد في التحويل (${result.shortPaid.length} بوليصة — عجز ${result.totals.shortPaidDeficitAmount.toLocaleString()} ج.م):*`
    );
    result.shortPaid.slice(0, 15).forEach((item, i) => {
      lines.push(
        `${i + 1}) بوليصة: ${item.trackingKey} | محوّل: ${item.sheetNetPayout.toLocaleString()} ج.م من أصل ${(item.expectation?.expectedCarrierBankNet ?? item.expectation?.expectedNetPayout ?? 0).toLocaleString()} ج.م (عجز ${Math.abs(item.netVariance).toLocaleString()} ج.م)`
      );
    });
    lines.push('');
  }

  const wrongfulPickups = result.pickupFeeAudits.filter(p => p.verdict === 'wrongful_deduction');
  if (wrongfulPickups.length > 0) {
    lines.push(
      `🚐 *خصومات رسوم بيك أب خاطئة رغم استيفاء الحد المجاني (${wrongfulPickups.length} خصم — إجمالي ${result.totals.wrongfulPickupFeeAmount.toLocaleString()} ج.م):*`
    );
    wrongfulPickups.forEach((p, i) => {
      lines.push(
        `${i + 1}) حركة: ${p.transactionId} (${p.txDate}) | بيك أب: ${p.matchedPickupIds.join(', ') || p.pickupDates.join(', ')} | عدد الشحنات: ${p.shipmentsPickedCount} (≥ ${p.minRequiredForFree}) | خصم خاطئ: ${p.overchargeAmount.toLocaleString()} ج.م`
      );
    });
    lines.push('');
  }

  const uncompensatedRateAnoms = result.feeAnomalies.filter(
    f => f.isRateOrSizeOvercharge && !f.compensatedInCredits && f.netUncompensatedOvercharge > 0
  );
  if (uncompensatedRateAnoms.length > 0) {
    lines.push(
      `📦 *فروقات تسعير مناطق ومقاسات شحن لم تنزل في محفظة النقاط Bosta Credits (${uncompensatedRateAnoms.length} شحنة — إجمالي ${result.totals.uncompensatedRateSizeOverchargeAmount.toLocaleString()} ج.م):*`
    );
    uncompensatedRateAnoms.slice(0, 15).forEach((f, i) => {
      lines.push(
        `${i + 1}) بوليصة: ${f.trackingKey} | ${f.dropoffCity || '-'} | حجم مسجل: ${f.packageSize} | شحن مخصوم: ${f.shippingFees} ج.م بدل ${f.expectedNormalSizeShippingFee ?? f.expectedBaseShippingFee ?? '-'} ج.م | فرق شامل الضريبة: +${f.netUncompensatedOvercharge.toLocaleString()} ج.م`
      );
    });
    lines.push('');
  }

  if (
    result.totals.returnedInsuranceCount > 0 ||
    result.totals.returnedUntouchedOpeningCount > 0 ||
    result.totals.forbiddenOpenFeeCount > 0
  ) {
    lines.push(
      `🔍 *خصومات غير مستحقة على الرسوم:*` +
        (result.totals.returnedInsuranceCount > 0
          ? `\n- تأمين تحصيل على مرتجعات لم تُحصّل: ${result.totals.returnedInsuranceCount} شحنة (${result.totals.returnedInsuranceWithVat.toLocaleString()} ج.م شاملة الضريبة)`
          : '') +
        (result.totals.returnedUntouchedOpeningCount > 0
          ? `\n- رسوم فتح شحنة على مرتجعات لم تصل للعميل / لم يفتحها: ${result.totals.returnedUntouchedOpeningCount} شحنة (${result.totals.returnedUntouchedOpeningWithVat.toLocaleString()} ج.م شاملة الضريبة)`
          : '') +
        (result.totals.forbiddenOpenFeeCount > 0
          ? `\n- خصم فتح شحنة رغم وجود نص «غير مسموح بالمعاينة» في ملاحظات البوليصة: ${result.totals.forbiddenOpenFeeCount} شحنة (${result.totals.forbiddenOpenFeeWithVat.toLocaleString()} ج.م شاملة الضريبة)`
          : '')
    );
    lines.push('');
  }

  const actionableExchangeIssues = result.exchangeAudits.filter(ex => ex.oldItemStatusFlag !== 'exchange_ok');
  if (actionableExchangeIssues.length > 0) {
    lines.push(
      `🔄 *مخالفات شحنات الاستبدال والجزئي (${actionableExchangeIssues.length} تنبيه — ${result.totals.exchangeRiskAmount.toLocaleString()} ج.م):*`
    );
    actionableExchangeIssues.slice(0, 10).forEach((ex, i) => {
      lines.push(`${i + 1}) بوليصة: ${ex.trackingKey} | ${ex.reasonSummary}`);
    });
    lines.push('');
  }

  if (result.missingCompensations.length > 0) {
    lines.push(
      `🛡️ *شحنات مفقودة/تالفة أو بتعويض منقوص (${result.missingCompensations.length} شحنة — إجمالي الفجوة ${result.totals.missingCompensationsAmount.toLocaleString()} ج.م):*`
    );
    result.missingCompensations.slice(0, 15).forEach((m, i) => {
      lines.push(
        `${i + 1}) بوليصة: ${m.trackingKey} | ${m.packageDescription || m.customerName || '-'} | ${m.sheetStatus} | مطالب بـ: ${m.estimatedValue.toLocaleString()} ج.م`
      );
    });
    lines.push('');
  }

  if (result.pickupRequestsSummary.crossBrandSwaps.length > 0) {
    const actionableSwaps = result.pickupRequestsSummary.crossBrandSwaps.filter(
      s => s.kind === 'paired_two_way_swap' || s.affectedReturnedShipments.length > 0
    );
    if (actionableSwaps.length > 0) {
      const totalSwappedReturns = actionableSwaps.reduce(
        (acc, s) => acc + s.affectedReturnedShipments.length,
        0
      );
      lines.push(
        `🔀 *تبديل مخازن وعنوان رجوع الشحنات أثناء البيك أب (${actionableSwaps.length} واقعة — ${totalSwappedReturns} بوليصة مرتجعة متأثرة):*`
      );
      actionableSwaps.forEach((s, i) => {
        if (s.kind === 'paired_two_way_swap') {
          lines.push(
            `${i + 1}) يوم ${s.date}: بيك أب #${s.pickupId} (مخزن ${s.warehouseHomeBrand}: سُحب ${s.pickedUpCount} وتأكد ${s.confirmedCount ?? '-'}) ↔ بيك أب #${s.partnerPickupId} (مخزن ${s.partnerWarehouseHomeBrand}: سُحب ${s.partnerPickedUpCount} وتأكد ${s.partnerConfirmedCount ?? '-'})`
          );
        } else {
          lines.push(
            `${i + 1}) يوم ${s.date}: بيك أب #${s.pickupId} (حساب ${s.recordedBrandName} عند مخزن ${s.warehouseHomeBrand} — شحنات فعلية: ${s.actualShipmentsBrand})`
          );
        }
        if (s.affectedReturnedShipments.length > 0) {
          const sampleRets = s.affectedReturnedShipments
            .slice(0, 15)
            .map(r => `${r.trackingKey} (${r.actualBrandName} ← راجعة خطأ لـ ${r.routedReturnWarehouse})`)
            .join(' | ');
          lines.push(`   بوالص المرتجعات المتأثرة: ${sampleRets}`);
        }
      });
      lines.push('');
    }
  }

  const shortCashouts = result.cashoutForensicSummary.cashoutAudits.filter(
    c => c.verdict === 'short_cashout_deficit'
  );
  if (shortCashouts.length > 0) {
    lines.push(
      `🏦 *عجز في دفعات التحويل (المبلغ المحوّل أقل من بوالص الدفعة — ${shortCashouts.length} دفعة بإجمالي عجز ${result.totals.cashoutShortfallAmount.toLocaleString()} ج.م):*`
    );
    shortCashouts.slice(0, 10).forEach((c, i) => {
      const suspectStr =
        c.suspectedOmittedOrders.length > 0
          ? ` | بوليصة مطابقة للفرق: ${c.suspectedOmittedOrders[0].trackingKey}${
              c.suspectedOmittedOrders[0].pairWithTrackingKey
                ? ` + ${c.suspectedOmittedOrders[0].pairWithTrackingKey}`
                : ''
            }`
          : '';
      lines.push(
        `${i + 1}) دفعة ${c.cashoutId} (${c.date || '-'}): مستحق ${c.expectedFromOrdersNet.toLocaleString()} ج.م ← محوّل ${c.cashoutAmount.toLocaleString()} ج.م (عجز ${Math.abs(c.unexplainedVariance).toLocaleString()} ج.م)${suspectStr}`
      );
    });
    lines.push('');
  }

  const phantomAlerts = result.cashoutForensicSummary.phantomCashoutOrders.filter(
    p => p.status === 'phantom_missing_in_tx'
  );
  if (phantomAlerts.length > 0) {
    lines.push(
      `👻 *بوالص مختومة بـ Cash-out ID غير موجود نهائياً في كشف حساب Transactions (${phantomAlerts.length} بوليصة — إجمالي ${result.totals.phantomCashoutAmount.toLocaleString()} ج.م):*`
    );
    phantomAlerts.slice(0, 15).forEach((p, i) => {
      lines.push(
        `${i + 1}) بوليصة: ${p.trackingKey} | كود الدفعة الوهمي: ${p.sheetCashoutId} | صافي: ${p.sheetNetPayout.toLocaleString()} ج.م`
      );
    });
    lines.push('');
  }

  const dvcShortAlerts = result.cashoutForensicSummary.deliveriesVsCyclesMismatches.filter(
    m => m.mismatchKind === 'cod_short_in_cycles' || m.mismatchKind === 'cod_zero_in_cycles'
  );
  if (dvcShortAlerts.length > 0) {
    lines.push(
      `⚖️ *تضارب قيمة التحصيل (COD) بين Deliveries و Cash Cycles (${dvcShortAlerts.length} بوليصة):*`
    );
    dvcShortAlerts.slice(0, 15).forEach((m, i) => {
      lines.push(
        `${i + 1}) بوليصة: ${m.trackingKey} | Deliveries: ${m.deliveriesCod.toLocaleString()} ج.م ← Cash Cycles: ${m.cyclesCod.toLocaleString()} ج.م (عجز ${m.codDifference.toLocaleString()} ج.م)`
      );
    });
    lines.push('');
  }

  const bankMissingAlerts = result.cashoutForensicSummary.cashoutAudits.filter(
    c => c.bankMatchStatus === 'bank_missing_deposit' || c.bankMatchStatus === 'bank_short_deposit'
  );
  if (bankMissingAlerts.length > 0) {
    lines.push(
      `💳 *دفعات لم تصل لحساب البنك أو وصلت ناقصة بمطابقة كشف البنك (${bankMissingAlerts.length} دفعة):*`
    );
    bankMissingAlerts.slice(0, 10).forEach((c, i) => {
      lines.push(
        c.bankMatchStatus === 'bank_missing_deposit'
          ? `${i + 1}) دفعة ${c.cashoutId} (${c.date}): قيمة ${c.cashoutAmount.toLocaleString()} ج.م — لم يظهر إيداع مطابق بكشف البنك`
          : `${i + 1}) دفعة ${c.cashoutId} (${c.date}): محوّل ببوسطة ${c.cashoutAmount.toLocaleString()} ج.م ← وصل البنك ${c.bankMatchedAmount?.toLocaleString()} ج.م (عجز ${Math.abs(c.bankDepositDiff || 0).toLocaleString()} ج.م)`
      );
    });
    lines.push('');
  }

  const grandClaim =
    Math.round(
      (result.totals.collectedUntransferredAmount +
        result.totals.uncollectedDeliveredAmount +
        result.totals.shortPaidDeficitAmount +
        result.totals.cashoutShortfallAmount +
        result.totals.phantomCashoutAmount +
        result.totals.bankMissingDepositAmount +
        result.totals.bankShortDepositAmount +
        result.totals.wrongfulPickupFeeAmount +
        result.totals.uncompensatedRateSizeOverchargeAmount +
        result.totals.returnedInsuranceWithVat +
        result.totals.returnedUntouchedOpeningWithVat +
        result.totals.missingCompensationsAmount) *
        100
    ) / 100;
  lines.push(`💰 *إجمالي المطالبة المستحقة للمراجعة والتحويل:* ${grandClaim.toLocaleString()} ج.م`);
  lines.push('يرجى الإفادة بموعد التوريد المالي أو كود التسوية (Cash-out ID). شكراً لكم.');
  return lines.join('\n');
}
