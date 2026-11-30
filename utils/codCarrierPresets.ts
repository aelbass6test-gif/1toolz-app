import { CodCarrierPresetId } from '../types';

export interface CarrierPresetDefinition {
  id: CodCarrierPresetId;
  labelAr: string;
  shortLabel: string;
  orderCarrierName: string;
  fileNameHints: string[];
  headerSignatureHints: string[];
  trackingPatterns: string[];
  referencePatterns: string[];
  codPatterns: string[];
  feesPatterns: string[];
  netPatterns: string[];
  statusPatterns: string[];
  paymentStatusPatterns: string[];
  cashoutIdPatterns: string[];
  deliveredAtPatterns: string[];
  datePatterns: string[];
  phonePatterns: string[];
  cityPatterns: string[];
  defaultMaxExpectedShippingFee: number;
  defaultGraceDays: number;
}

export const CARRIER_PRESETS: Record<CodCarrierPresetId, CarrierPresetDefinition> = {
  auto: {
    id: 'auto',
    labelAr: 'تعرّف تلقائي ذكي (كل الشركات)',
    shortLabel: 'تلقائي',
    orderCarrierName: 'بوسطة',
    fileNameHints: [],
    headerSignatureHints: [],
    trackingPatterns: [
      'tracking number',
      'trackingnumber',
      'tracking_number',
      'tracking code',
      'waybill',
      'awb',
      'shipment code',
      'code',
      'بوليصة',
      'بوليصه',
      'رقم الشحنة',
      'رقم الشحنه',
      'رقم البوليصة',
      'رقم التتبع',
      'كود الشحنة'
    ],
    referencePatterns: [
      'business reference number',
      'business reference',
      'order reference',
      'client reference',
      'shipper ref',
      'reference number',
      'الرقم المرجعي',
      'رقم الأوردر',
      'رقم الطلب'
    ],
    codPatterns: [
      'cod amount',
      'cod',
      'collected amount',
      'cash collected',
      'total amount',
      'قيمة التحصيل',
      'المبلغ المحصل',
      'التحصيل'
    ],
    feesPatterns: [
      'total fees',
      'shipping fee',
      'shipping cost',
      'delivery fee',
      'shipment fees',
      'مصاريف الشحن',
      'تكلفة الشحن',
      'رسوم الشحن'
    ],
    netPatterns: [
      'net value',
      'net payout',
      'net amount',
      'net cod',
      'صافي التحويل',
      'صافي المستحق',
      'الصافي'
    ],
    statusPatterns: ['delivery state', 'order status', 'shipment status', 'status', 'state', 'حالة الشحنة', 'الحالة'],
    paymentStatusPatterns: ['payment status', 'settlement status', 'حالة الدفع', 'حالة التحويل', 'حالة التسوية'],
    cashoutIdPatterns: ['cash-out id', 'cashout id', 'cashout_id', 'batch id', 'remittance id', 'رقم التحويل', 'رقم التسوية'],
    deliveredAtPatterns: ['delivered at', 'confirmed delivery at', 'delivery date', 'تاريخ التسليم'],
    datePatterns: ['paid at', 'payout date', 'settlement date', 'delivered at', 'created at', 'التاريخ', 'date'],
    phonePatterns: ['consignee phone', 'receiver phone', 'customer phone', 'phone', 'mobile', 'هاتف', 'موبايل'],
    cityPatterns: ['dropoff city', 'city', 'governorate', 'destination', 'المحافظة', 'المدينة'],
    defaultMaxExpectedShippingFee: 110,
    defaultGraceDays: 5
  },
  bosta: {
    id: 'bosta',
    labelAr: 'بوسطة (Bosta)',
    shortLabel: 'بوسطة',
    orderCarrierName: 'بوسطة',
    fileNameHints: ['bosta', 'بوسطة', 'بوسطه', 'cash cycle', 'cash_cycle'],
    headerSignatureHints: ['tracking number', 'delivery state', 'confirmed delivery at', 'cash-out id', 'bosta fees'],
    trackingPatterns: ['tracking number', 'trackingnumber', 'bosta tracking'],
    referencePatterns: ['business reference number', 'business reference'],
    codPatterns: ['cod', 'cod amount'],
    feesPatterns: ['total fees', 'bosta fees', 'shipping fee'],
    netPatterns: ['net value', 'net payout'],
    statusPatterns: ['delivery state', 'order status', 'state'],
    paymentStatusPatterns: ['payment status'],
    cashoutIdPatterns: ['cash-out id', 'cashout id'],
    deliveredAtPatterns: ['confirmed delivery at', 'delivered at'],
    datePatterns: ['paid at', 'confirmed delivery at', 'created at'],
    phonePatterns: ['consignee phone', 'phone'],
    cityPatterns: ['dropoff city', 'drop off city', 'city'],
    defaultMaxExpectedShippingFee: 110,
    defaultGraceDays: 5
  },
  turbo: {
    id: 'turbo',
    labelAr: 'تيربو (Turbo)',
    shortLabel: 'تيربو',
    orderCarrierName: 'تيربو',
    fileNameHints: ['turbo', 'تيربو', 'تربو'],
    headerSignatureHints: ['airway bill', 'airway_bill', 'turbo', 'main_client_code', 'order code', 'كود تيربو', 'رقم البوليصه'],
    trackingPatterns: ['airway_bill', 'airway bill', 'order_code', 'order code', 'كود الشحنة', 'code', 'tracking'],
    referencePatterns: ['client_code', 'order_number', 'reference', 'رقم الطلب', 'الرقم المرجعي'],
    codPatterns: ['amount_to_be_collected', 'cod', 'total_amount', 'المطلوب تحصيله', 'قيمة الأوردر', 'المبلغ'],
    feesPatterns: ['shipping_fees', 'delivery_fees', 'shipping_cost', 'مصاريف الشحن', 'تكلفة الشحن', 'رسوم'],
    netPatterns: ['net_amount', 'net_value', 'due_amount', 'الصافي', 'المستحق للعميل'],
    statusPatterns: ['order_status', 'status', 'حالة الأوردر', 'حالة الشحنة', 'الحالة'],
    paymentStatusPatterns: ['payment_status', 'collection_status', 'حالة التحصيل', 'حالة السداد'],
    cashoutIdPatterns: ['collection_code', 'batch_number', 'settlement_id', 'رقم الشيت', 'رقم التسوية'],
    deliveredAtPatterns: ['delivered_date', 'delivery_date', 'تاريخ التسليم'],
    datePatterns: ['settlement_date', 'delivered_date', 'created_at', 'التاريخ'],
    phonePatterns: ['receiver_phone', 'customer_phone', 'phone', 'mobile', 'الهاتف', 'الموبايل'],
    cityPatterns: ['government', 'governorate', 'area', 'city', 'المحافظة', 'المنطقة'],
    defaultMaxExpectedShippingFee: 95,
    defaultGraceDays: 5
  },
  aramex: {
    id: 'aramex',
    labelAr: 'أرامكس (Aramex)',
    shortLabel: 'أرامكس',
    orderCarrierName: 'أرامكس',
    fileNameHints: ['aramex', 'ارامكس', 'أرامكس'],
    headerSignatureHints: ['awb', 'waybill', 'shipper ref', 'consignee', 'cod amount', 'aramex'],
    trackingPatterns: ['awb', 'waybill', 'shipment number', 'hawb', 'tracking'],
    referencePatterns: ['shipper ref', 'reference1', 'reference 1', 'shipper reference', 'reference'],
    codPatterns: ['cod amount', 'cod', 'collect amount', 'cash on delivery'],
    feesPatterns: ['freight', 'shipping charges', 'total charges', 'service charge', 'fees'],
    netPatterns: ['net remitted', 'net amount', 'net cod', 'remitted amount'],
    statusPatterns: ['last status', 'delivery status', 'status', 'shipment status'],
    paymentStatusPatterns: ['cod status', 'remittance status', 'payment status'],
    cashoutIdPatterns: ['remittance batch', 'batch no', 'payment ref', 'cheque no'],
    deliveredAtPatterns: ['delivery date', 'pod date'],
    datePatterns: ['remittance date', 'delivery date', 'pickup date'],
    phonePatterns: ['consignee phone', 'consignee mobile', 'phone'],
    cityPatterns: ['destination city', 'city', 'destination'],
    defaultMaxExpectedShippingFee: 125,
    defaultGraceDays: 7
  },
  mylers: {
    id: 'mylers',
    labelAr: 'مايلرز (Mylerz)',
    shortLabel: 'مايلرز',
    orderCarrierName: 'مايلرز',
    fileNameHints: ['mylerz', 'mylers', 'مايلرز'],
    headerSignatureHints: ['barcode', 'mylerz', 'cod value', 'service fee', 'merchant ref'],
    trackingPatterns: ['barcode', 'package barcode', 'awb', 'tracking number'],
    referencePatterns: ['merchant ref', 'merchant reference', 'order id', 'reference'],
    codPatterns: ['cod value', 'cod amount', 'cod'],
    feesPatterns: ['service fee', 'shipping fee', 'total fee', 'fees'],
    netPatterns: ['net amount', 'net transfer', 'net payout', 'net'],
    statusPatterns: ['package status', 'status', 'delivery status'],
    paymentStatusPatterns: ['transfer status', 'settlement status', 'payment status'],
    cashoutIdPatterns: ['transfer id', 'batch id', 'settlement id'],
    deliveredAtPatterns: ['delivery date', 'delivered at'],
    datePatterns: ['transfer date', 'delivery date', 'creation date'],
    phonePatterns: ['customer mobile', 'phone', 'mobile'],
    cityPatterns: ['zone', 'neighborhood', 'city'],
    defaultMaxExpectedShippingFee: 100,
    defaultGraceDays: 5
  },
  jt: {
    id: 'jt',
    labelAr: 'J&T Express',
    shortLabel: 'J&T',
    orderCarrierName: 'J&T Express',
    fileNameHints: ['j&t', 'jt ', 'jtexpress', 'j&t express', 'جيه اند تي'],
    headerSignatureHints: ['waybill no', 'billcode', 'waybill number', 'j&t', 'freight'],
    trackingPatterns: ['waybill no', 'billcode', 'waybill number', 'waybill'],
    referencePatterns: ['order no', 'customer order id', 'order number', 'txlogisticid'],
    codPatterns: ['cod amount', 'cod fee', 'cod'],
    feesPatterns: ['freight', 'shipping fee', 'total charge'],
    netPatterns: ['net settlement', 'net amount', 'settlement amount'],
    statusPatterns: ['scan status', 'delivery status', 'order status', 'status'],
    paymentStatusPatterns: ['settlement status', 'payment status'],
    cashoutIdPatterns: ['settlement no', 'bill id', 'batch no'],
    deliveredAtPatterns: ['sign time', 'delivery time', 'delivered date'],
    datePatterns: ['settlement date', 'sign time', 'scan time'],
    phonePatterns: ['receiver phone', 'phone', 'mobile'],
    cityPatterns: ['receiver city', 'city', 'province'],
    defaultMaxExpectedShippingFee: 95,
    defaultGraceDays: 5
  },
  r2s: {
    id: 'r2s',
    labelAr: 'R2S Logistics',
    shortLabel: 'R2S',
    orderCarrierName: 'R2S',
    fileNameHints: ['r2s', 'ار تو اس'],
    headerSignatureHints: ['waybill no', 'r2s', 'cod collected', 'delivery charge'],
    trackingPatterns: ['waybill no', 'airway bill', 'tracking number', 'waybill'],
    referencePatterns: ['client order no', 'reference number', 'order number'],
    codPatterns: ['cod collected', 'cod amount', 'cod'],
    feesPatterns: ['delivery charge', 'shipping fee', 'total deduction'],
    netPatterns: ['net payable', 'net amount', 'payout'],
    statusPatterns: ['current status', 'status', 'delivery status'],
    paymentStatusPatterns: ['payout status', 'payment status'],
    cashoutIdPatterns: ['payout ref', 'batch id', 'remittance id'],
    deliveredAtPatterns: ['delivered date', 'delivery date'],
    datePatterns: ['payout date', 'delivered date', 'created date'],
    phonePatterns: ['customer phone', 'phone', 'mobile'],
    cityPatterns: ['city', 'governorate'],
    defaultMaxExpectedShippingFee: 105,
    defaultGraceDays: 5
  }
};

export interface DetectedCarrierResult {
  presetId: CodCarrierPresetId;
  carrierName: string;
  confidence: 'high' | 'medium' | 'fallback';
}

export function detectCarrierFromHeadersAndFilename(
  fileName: string,
  headers: string[],
  preferredPreset: CodCarrierPresetId = 'auto'
): DetectedCarrierResult {
  if (preferredPreset !== 'auto' && CARRIER_PRESETS[preferredPreset]) {
    const preset = CARRIER_PRESETS[preferredPreset];
    return {
      presetId: preset.id,
      carrierName: preset.orderCarrierName,
      confidence: 'high'
    };
  }

  const lowName = (fileName || '').toLowerCase();
  const lowHeaders = headers.map(h => String(h || '').trim().toLowerCase());

  const candidateIds: CodCarrierPresetId[] = ['turbo', 'aramex', 'mylers', 'jt', 'r2s', 'bosta'];
  let bestId: CodCarrierPresetId = 'bosta';
  let bestScore = 0;

  for (const id of candidateIds) {
    const def = CARRIER_PRESETS[id];
    let score = 0;
    for (const hint of def.fileNameHints) {
      if (lowName.includes(hint)) score += 3;
    }
    for (const sig of def.headerSignatureHints) {
      if (lowHeaders.some(h => h === sig || h.includes(sig))) {
        score += 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }

  const chosen = CARRIER_PRESETS[bestId];
  return {
    presetId: bestId,
    carrierName: chosen.orderCarrierName,
    confidence: bestScore >= 4 ? 'high' : bestScore >= 2 ? 'medium' : 'fallback'
  };
}

export const EGYPTIAN_BANK_PRESETS: Array<{
  id: string;
  labelAr: string;
  keywords: string[];
}> = [
  { id: 'eg_ach_pdf', labelAr: 'إشعار تحويل بنكي EG-ACH (PDF)', keywords: ['eg-ach', 'ach', 'tcibeegcx'] },
  { id: 'cib', labelAr: 'البنك التجاري الدولي CIB', keywords: ['cib', 'cibeegcx'] },
  { id: 'nbe', labelAr: 'البنك الأهلي المصري NBE', keywords: ['nbe', 'الأهلي', 'الاهلي', 'nbegegcx'] },
  { id: 'banque_misr', labelAr: 'بنك مصر Banque Misr', keywords: ['banque misr', 'بنك مصر', 'bmi'] },
  { id: 'qnb', labelAr: 'بنك QNB الأهلي', keywords: ['qnb'] },
  { id: 'alexbank', labelAr: 'بنك الإسكندرية AlexBank', keywords: ['alexbank', 'alex bank', 'الاسكندرية'] },
  { id: 'instapay', labelAr: 'إنستاباي InstaPay', keywords: ['instapay', 'ipn', 'إنستاباي', 'انستاباي'] }
];
