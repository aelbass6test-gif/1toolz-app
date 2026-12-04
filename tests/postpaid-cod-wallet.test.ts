import assert from 'node:assert/strict';
import {
  getExpectedOrderWalletBreakdown,
  hasRealCarrierWaybill,
  isCancelledOrderWithShippingLoss,
  reconcileOrderWalletState,
} from '../utils/financials';
import { Order, Settings, Wallet } from '../types';

const baseSettings: Settings = {
  enableGlobalFinancials: true,
  inspectionFee: 7,
  enableInspectionFee: true,
  isInspectionFeeActiveByDefault: true,
  shippingVatRate: 0.14,
  insuranceFeePercent: 0,
  enableGlobalCod: true,
  codThreshold: 500,
  codFeeRate: 1,
  codTaxRate: 14,
  returnShippingFee: 105,
  enableReturnShipping: true,
  shippingOptions: {
    'بوسطة': [
      {
        id: 'bosta-kf',
        label: 'كفر الشيخ',
        details: 'بوسطة',
        deliveryPrice: 105,
        extraKgPrice: 5,
        returnPrice: 105,
        exchangePrice: 105,
        cashCollectionPrice: 0,
        returnToSenderPrice: 105,
        baseWeight: 5,
        active: true,
      },
    ],
  },
  companySpecificFees: {
    'بوسطة': {
      useCustomFees: true,
      enableInspectionFee: true,
      inspectionFee: 7,
      insuranceFeePercent: 0.68,
      enableFixedReturn: true,
      returnShippingFee: 105,
      enableCodFees: true,
      codThreshold: 500,
      codFeeRate: 1,
      codTaxRate: 14,
      shippingVatRate: 0.14,
    },
  },
  products: [],
  activeShippingCompany: 'بوسطة',
  shippingCompanies: ['بوسطة'],
} as unknown as Settings;

const baseOrder: Order = {
  id: 'ord-727764',
  orderNumber: '727764',
  customerName: 'عبده سعيد',
  customerPhone: '01050511791',
  shippingArea: 'كفر الشيخ',
  shippingCompany: 'بوسطة',
  shippingBillingMode: 'postpaid_cod',
  payWithBostaPoints: false,
  status: 'تم_الارسال',
  paymentStatus: 'غير مدفوع' as any,
  waybillNumber: '940933931',
  productPrice: 650,
  shippingFee: 100,
  isManualShippingOverride: false,
  totalPrice: 760,
  weight: 1,
  items: [{ productId: 'p1', name: 'دريل', quantity: 1, price: 650, cost: 400 }],
  isInsured: true,
  includeInspectionFee: true,
  allowOpenShipment: true,
  shippingAndInsuranceDeducted: true,
  inspectionFeeDeducted: true,
  createdAt: '2026-12-03T19:00:00.000Z',
  updatedAt: '2026-12-03T19:00:00.000Z',
} as Order;

// 1. Postpaid COD order in transit (تم_الارسال / قيد_الشحن / تم_توصيلها without collection) must NOT deduct carrier fees yet.
for (const status of ['تم_الارسال', 'قيد_الشحن', 'تم_توصيلها'] as const) {
  const b = getExpectedOrderWalletBreakdown({ ...baseOrder, status }, baseSettings);
  assert.equal(b.isEligible, true);
  assert.equal(b.isCollected, false);
  assert.equal(b.isReturned, false);
  assert.equal(b.expectedCod, 0, `${status}: expectedCod must be 0`);
  assert.equal(b.totalCarrierFees, 0, `${status}: totalCarrierFees must be 0 for postpaid_cod`);
  assert.equal(b.expectedNet, 0, `${status}: expectedNet must be 0 for postpaid_cod`);
}

// 2. Reconcile must remove premature dispatch deductions and restore wallet balance without leaving negative net.
const walletWithPrematureDeductions: Wallet = {
  balance: 1000 - 133.59,
  transactions: [
    {
      id: 'insp_expense_ord-727764',
      type: 'سحب',
      amount: 7,
      date: '2026-12-03T19:00:00.000Z',
      note: 'خصم رسوم معاينة أوردر #727764',
      category: 'inspection',
      status: 'completed',
      orderId: 'ord-727764',
      orderNumber: '727764',
    },
    {
      id: 'insure_ord-727764',
      type: 'سحب',
      amount: 5.18,
      date: '2026-12-03T19:00:00.000Z',
      note: 'خصم رسوم تأمين أوردر #727764',
      category: 'insurance',
      status: 'completed',
      orderId: 'ord-727764',
      orderNumber: '727764',
    },
    {
      id: 'vat_ord-727764',
      type: 'سحب',
      amount: 16.41,
      date: '2026-12-03T19:00:00.000Z',
      note: 'خصم ضريبة القيمة المضافة لطلب شحن (14%) #727764',
      category: 'vat',
      status: 'completed',
      orderId: 'ord-727764',
      orderNumber: '727764',
    },
    {
      id: 'ship_ord-727764',
      type: 'سحب',
      amount: 105,
      date: '2026-12-03T19:00:00.000Z',
      note: 'مصاريف شحن أوردر #727764',
      category: 'shipping',
      status: 'completed',
      orderId: 'ord-727764',
      orderNumber: '727764',
    },
  ],
};

const refundedResult = reconcileOrderWalletState(walletWithPrematureDeductions, baseOrder, baseSettings);
assert.equal(refundedResult.changed, true);
assert.equal(refundedResult.wallet.balance, 1000, 'Wallet balance must be restored to 1000 after removing premature dispatch fees');
assert.equal(refundedResult.wallet.transactions.length, 0, 'All premature dispatch-time fee rows should be removed while in transit');
assert.equal(refundedResult.removedIds.length, 4);

// 3. When collected (تم_التحصيل), COD deposit and all applicable carrier fees (shipping, insurance, VAT, inspection, COD) settle together.
const collectedOrder: Order = {
  ...baseOrder,
  status: 'تم_التحصيل',
  collectionProcessed: true,
};
const collectedBreakdown = getExpectedOrderWalletBreakdown(collectedOrder, baseSettings);
assert.equal(collectedBreakdown.isCollected, true);
assert.equal(collectedBreakdown.expectedCod, 757);
assert.equal(collectedBreakdown.shippingFee, 105);
assert.ok(collectedBreakdown.insuranceFee > 0);
assert.ok(collectedBreakdown.vatFee > 0);
assert.equal(collectedBreakdown.inspectionFee, 7);
assert.ok(collectedBreakdown.codFee > 0);
assert.equal(
  collectedBreakdown.expectedNet,
  Math.round((collectedBreakdown.expectedCod - collectedBreakdown.totalCarrierFees) * 100) / 100
);

const settledWallet = reconcileOrderWalletState(refundedResult.wallet, collectedOrder, baseSettings);
assert.equal(settledWallet.changed, true);
assert.equal(
  settledWallet.wallet.balance,
  Math.round((1000 + collectedBreakdown.expectedNet) * 100) / 100
);

// 4. Returns & post-dispatch cancellations still settle outbound + return carrier fees.
for (const retOrder of [
  { ...baseOrder, status: 'مرتجع' as const },
  { ...baseOrder, status: 'فشل_التوصيل' as const },
  { ...baseOrder, status: 'ملغي' as const, waybillNumber: '940933931' },
]) {
  const rb = getExpectedOrderWalletBreakdown(retOrder, baseSettings);
  assert.equal(rb.isReturned, true, `${retOrder.status} with waybill must be treated as return`);
  assert.equal(rb.expectedCod, 0);
  assert.ok(rb.shippingFee > 0 && rb.returnFee > 0 && rb.totalCarrierFees > 0);
}

// 5. Cancellation before dispatch (no waybill, not deducted) incurs 0 fees.
const preDispatchCancelled = getExpectedOrderWalletBreakdown(
  {
    ...baseOrder,
    status: 'ملغي',
    waybillNumber: '',
    bostaTrackingNumber: '',
    turboTrackingNumber: '',
    shippingAndInsuranceDeducted: false,
    inspectionFeeDeducted: false,
  },
  baseSettings
);
assert.equal(preDispatchCancelled.isDispatched, false);
assert.equal(preDispatchCancelled.isReturned, false);
assert.equal(preDispatchCancelled.totalCarrierFees, 0);
assert.equal(preDispatchCancelled.expectedNet, 0);

// 6. Shipping points (prepaid) never deducts carrier fees from Central Wallet, and deposits full COD upon collection.
const prepaidInTransit = getExpectedOrderWalletBreakdown(
  { ...baseOrder, shippingBillingMode: 'shipping_points', payWithBostaPoints: true, status: 'تم_الارسال' },
  baseSettings
);
assert.equal(prepaidInTransit.totalCarrierFees, 0);
assert.equal(prepaidInTransit.expectedNet, 0);

const prepaidCollected = getExpectedOrderWalletBreakdown(
  { ...baseOrder, shippingBillingMode: 'shipping_points', payWithBostaPoints: true, status: 'تم_التحصيل', collectionProcessed: true },
  baseSettings
);
assert.equal(prepaidCollected.totalCarrierFees, 0);
assert.equal(prepaidCollected.expectedCod, 757);
assert.equal(prepaidCollected.expectedNet, 757);

// 7. All-inclusive Bosta sheet import keeps sheet carrier fee settled at dispatch/collection.
const sheetOrder = getExpectedOrderWalletBreakdown(
  {
    ...baseOrder,
    platform: 'bosta_sheet_import',
    status: 'تم_الارسال',
    shippingFee: 110,
    totalPrice: 760,
    codPayoutNetReceived: 650,
  },
  baseSettings
);
assert.equal(sheetOrder.isSheetAllInclusive, true);
assert.equal(sheetOrder.shippingFee, 110);
assert.equal(sheetOrder.totalCarrierFees, 110);

// 8. Pre-dispatch WhatsApp/Confirm It cancelled order (#727765 scenario) MUST NOT incur carrier fees
//    even if shippingAndInsuranceDeducted / inspectionFeeDeducted / returnFeeDeducted were erroneously stamped
//    or waybillNumber contains a placeholder / URL.
for (const badWaybill of ['', '   ', '-', 'null', 'https://bosta.co/tracking/preview']) {
  const whatsappCancelledPreDispatch: Order & { cancelledVia?: string } = {
    ...baseOrder,
    id: 'ord-727765',
    orderNumber: '727765',
    status: 'ملغي',
    waybillNumber: badWaybill,
    bostaTrackingNumber: '',
    bostaDeliveryId: '',
    turboTrackingNumber: '',
    shippingAndInsuranceDeducted: true,
    inspectionFeeDeducted: true,
    returnFeeDeducted: true,
    confirmItSync: {
      status: 'sent',
      sentAt: '2026-12-04T00:05:00.000Z',
      remoteStatus: 'cancelled',
    },
    cancelledVia: 'Confirm It',
  };

  assert.equal(hasRealCarrierWaybill(whatsappCancelledPreDispatch), false, `Bad waybill "${badWaybill}" must not count as real`);
  assert.equal(isCancelledOrderWithShippingLoss(whatsappCancelledPreDispatch), false);

  const cancelBreakdown = getExpectedOrderWalletBreakdown(whatsappCancelledPreDispatch, baseSettings);
  assert.equal(cancelBreakdown.isDispatched, false);
  assert.equal(cancelBreakdown.isCollected, false);
  assert.equal(cancelBreakdown.isReturned, false);
  assert.equal(cancelBreakdown.totalCarrierFees, 0);
  assert.equal(cancelBreakdown.expectedNet, 0);

  const walletWithWrongCancelDeductions: Wallet = {
    balance: 1000 - 127.89,
    transactions: [
      {
        id: 'insp_expense_ord-727765',
        type: 'سحب',
        amount: 7,
        date: '2026-12-04T00:09:00.000Z',
        note: 'خصم رسوم معاينة أوردر #727765',
        category: 'inspection',
        status: 'completed',
        orderId: 'ord-727765',
        orderNumber: '727765',
      },
      {
        id: 'insure_ord-727765',
        type: 'سحب',
        amount: 5.18,
        date: '2026-12-04T00:09:00.000Z',
        note: 'خصم رسوم تأمين أوردر #727765',
        category: 'insurance',
        status: 'completed',
        orderId: 'ord-727765',
        orderNumber: '727765',
      },
      {
        id: 'ship_ord-727765',
        type: 'سحب',
        amount: 100,
        date: '2026-12-04T00:09:00.000Z',
        note: 'مصاريف شحن أوردر #727765',
        category: 'shipping',
        status: 'completed',
        orderId: 'ord-727765',
        orderNumber: '727765',
      },
      {
        id: 'vat_ord-727765',
        type: 'سحب',
        amount: 15.71,
        date: '2026-12-04T00:09:00.000Z',
        note: 'خصم ضريبة القيمة المضافة لطلب شحن (14%) #727765',
        category: 'vat',
        status: 'completed',
        orderId: 'ord-727765',
        orderNumber: '727765',
      },
    ],
  };

  const healed = reconcileOrderWalletState(walletWithWrongCancelDeductions, whatsappCancelledPreDispatch, baseSettings);
  assert.equal(healed.changed, true);
  assert.equal(healed.wallet.balance, 1000, 'All 127.89 EGP wrongly deducted on pre-dispatch WhatsApp cancel must be restored');
  assert.equal(healed.wallet.transactions.length, 0);
  assert.equal(healed.removedIds.length, 4);
}

console.log('postpaid-cod-wallet tests passed');
