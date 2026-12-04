import assert from 'node:assert/strict';
import type { Order, Settings } from '../types';
import {
  buildCarrierPerformance,
  buildDailyTrend,
  buildGovernorateBreakdown,
  buildOrderAnalyticsSummary,
  buildTopProductsAnalytics,
  normalizeEgyptGovernorateName
} from '../utils/orderAnalytics';
import {
  calculateOrderProfitLoss,
  calculateOrderShippingAndFees,
  isCancelledOrderWithShippingLoss
} from '../utils/financials';

const settings: Settings = {
  storeName: 'متجر تجريبي',
  phone: '01000000000',
  address: 'القاهرة',
  enableGlobalFinancials: true,
  enableInsurance: true,
  insuranceRate: 1,
  enableInspection: true,
  inspectionFee: 7,
  enableGlobalCod: true,
  codThreshold: 1000,
  codFeeRate: 1,
  codTaxRate: 14,
  shippingVatRate: 0.14,
  enableReturnShipping: true,
  returnShippingFee: 0,
  products: [
    {
      id: 'prod-drill',
      name: 'دريل اكس باور 12 فولت',
      sku: 'DRL-12V',
      price: 649,
      costPrice: 517.5,
      stock: 10
    } as any
  ],
  shippingOptions: {},
  shippingCompanies: ['بوسطة']
} as unknown as Settings;

const makeOrder = (overrides: Partial<Order>): Order =>
  ({
    id: 'ord-1',
    orderNumber: '1001',
    customerName: 'عميل',
    customerPhone: '01012345678',
    customerAddress: 'القاهرة',
    governorate: 'القاهرة',
    shippingArea: 'القاهرة',
    productName: 'دريل اكس باور 12 فولت',
    weight: 1,
    discount: 0,
    preparationStatus: 'جاهز',
    items: [
      {
        productId: 'prod-drill',
        name: 'دريل اكس باور 12 فولت',
        quantity: 1,
        price: 649,
        cost: 517.5,
        weight: 1
      }
    ],
    productPrice: 649,
    productCost: 517.5,
    shippingFee: 100,
    totalPrice: 760,
    status: 'تم_التحصيل',
    paymentStatus: 'مدفوع',
    shippingCompany: 'بوسطة',
    date: '2026-12-01T10:00:00.000Z',
    ...overrides
  }) as Order;

const orders: Order[] = [
  // 1) Collected sheet order with English governorate & catalog item.name (no item.productName)
  makeOrder({
    id: 'ord-collected-1',
    platform: 'bosta_sheet_import',
    governorate: 'Qena',
    shippingArea: 'Qena',
    waybillNumber: '2657632137',
    bostaTrackingNumber: '2657632137',
    status: 'تم_التحصيل',
    paymentStatus: 'مدفوع',
    items: [
      {
        productId: 'bosta-custom-1',
        name: 'ماكينة لحام Max X-Po',
        quantity: 1,
        price: 1575,
        cost: 1251,
        weight: 2
      }
    ],
    productPrice: 1575,
    productCost: 1251,
    shippingFee: 147.6,
    totalPrice: 1735,
    totalAmountOverride: 1735,
    codPayoutNetReceived: 1587.4
  }),
  // 2) Delivered / collected regular order with 2 units
  makeOrder({
    id: 'ord-collected-2',
    governorate: 'القاهرة',
    waybillNumber: '940933931',
    bostaTrackingNumber: '940933931',
    status: 'تم_التوصيل',
    paymentStatus: 'مدفوع',
    items: [
      {
        productId: 'prod-drill',
        name: 'دريل اكس باور 12 فولت',
        quantity: 2,
        price: 649,
        cost: 517.5,
        weight: 1
      }
    ],
    productPrice: 1298,
    productCost: 1035,
    shippingFee: 100,
    totalPrice: 1400,
    totalAmountOverride: 1400
  }),
  // 3) Returned order (Port Said) - MUST NOT count inside "collected" products or revenue!
  makeOrder({
    id: 'ord-returned-1',
    platform: 'bosta_sheet_import',
    governorate: 'Port Said',
    shippingArea: 'Port Said',
    waybillNumber: '2774727760',
    bostaTrackingNumber: '2774727760',
    status: 'مرتجع',
    paymentStatus: 'مرتجع',
    items: [
      {
        productId: 'bosta-custom-1',
        name: 'ماكينة لحام Max X-Po',
        quantity: 1,
        price: 1550,
        cost: 1251,
        weight: 2
      }
    ],
    productPrice: 1550,
    productCost: 1251,
    shippingFee: 141.94,
    totalPrice: 0,
    totalAmountOverride: 0,
    codPayoutNetReceived: -141.94
  }),
  // 4) Cancelled order (must NOT appear in collected products or carrier delivery rate)
  makeOrder({
    id: 'ord-cancelled-1',
    status: 'ملغي',
    paymentStatus: 'مرتجع',
    items: [
      {
        productId: 'prod-drill',
        name: 'دريل اكس باور 12 فولت',
        quantity: 3,
        price: 649,
        cost: 517.5,
        weight: 1
      }
    ],
    productPrice: 1947
  }),
  // 5) Unshipped waiting order assigned to بوسطة (no waybill!)
  makeOrder({
    id: 'ord-pending-1',
    status: 'في_انتظار_المكالمة',
    paymentStatus: 'بانتظار الدفع',
    items: [
      {
        productId: 'prod-drill',
        name: 'دريل اكس باور 12 فولت',
        quantity: 1,
        price: 649,
        cost: 517.5,
        weight: 1
      }
    ]
  })
];

// 1) Governorates normalize English names cleanly to Arabic
assert.equal(normalizeEgyptGovernorateName('Qena'), 'قنا');
assert.equal(normalizeEgyptGovernorateName('Port Said'), 'بورسعيد');
assert.equal(normalizeEgyptGovernorateName('Cairo'), 'القاهرة');

// 2) Summary counts & collected scope strictly separate collected vs returned vs cancelled vs pending
const summary = buildOrderAnalyticsSummary(orders, settings, 'collected');
assert.equal(summary.totalCount, 5);
assert.equal(summary.collectedCount, 2);
assert.equal(summary.returnedCount, 1);
assert.equal(summary.cancelledCount, 1);
assert.equal(summary.pendingCount, 1);
assert.equal(summary.scopedCount, 2);
assert.equal(summary.deliverySuccessRate, 66.67);
assert.equal(summary.returnRate, 33.33);
assert.equal(summary.returnedLossTotal, 141.94);

// 3) Top Products in 'collected' scope MUST show real product names (never "منتج مجهول") and ONLY collected units!
const collectedProducts = buildTopProductsAnalytics(orders, settings, 'collected');
assert.equal(collectedProducts.length, 2);
const weldingProd = collectedProducts.find((p) => p.name.includes('ماكينة لحام'));
const drillProd = collectedProducts.find((p) => p.name.includes('دريل اكس باور'));
assert.ok(weldingProd, 'Must resolve item.name instead of منتج مجهول');
assert.ok(drillProd, 'Must resolve catalog item.name');
assert.equal(weldingProd.count, 1, 'Returned unit must not inflate collected product units');
assert.equal(weldingProd.returnedUnits, 1, 'Should still expose real return history');
assert.equal(weldingProd.returnRatePct, 50, '1 collected vs 1 returned => 50% return rate');
assert.equal(drillProd.count, 2, 'Cancelled/pending drill orders must not inflate collected count');

// 4) Governorates in 'collected' scope
const govs = buildGovernorateBreakdown(orders, settings, 'collected');
assert.deepEqual(
  govs.map((g) => g.name).sort(),
  ['القاهرة', 'قنا'].sort()
);

// 5) Carrier performance separates dispatched (3: 2 collected + 1 returned) vs preDispatch (1) & cancelled (1)
const carriers = buildCarrierPerformance(orders, settings);
assert.equal(carriers.length, 1);
assert.equal(carriers[0].name, 'بوسطة');
assert.equal(carriers[0].totalAssigned, 5);
assert.equal(carriers[0].dispatchedCount, 3);
assert.equal(carriers[0].preDispatchCount, 1);
assert.equal(carriers[0].cancelled, 1);
assert.equal(carriers[0].delivered, 2);
assert.equal(carriers[0].returned, 1);
assert.equal(carriers[0].rate, 66.67);

// 6) Daily trend in collected scope only includes dates with collected orders
const trend = buildDailyTrend(orders, settings, 'collected');
assert.equal(trend.length, 1);
assert.equal(trend[0].count, 2);

// 7) Regression: Pre-dispatch cancelled orders MUST NOT incur shipping loss or drag down daily net profit
// Even if shippingAndInsuranceDeducted was stamped true at creation (prepaid points mode) and cancelled via Confirm It before any waybill was generated!
const preDispatchCancelled = makeOrder({
  id: 'ord-cancel-pre',
  status: 'ملغي',
  paymentStatus: 'مرتجع',
  waybillNumber: '',
  bostaTrackingNumber: '',
  shippingBillingMode: 'shipping_points',
  payWithBostaPoints: true,
  shippingPointsDeducted: 120.89,
  shippingAndInsuranceDeducted: true,
  date: '2026-12-03T12:00:00.000Z',
  shippingFee: 100,
  productPrice: 649,
  productCost: 517.5,
  totalPrice: 750
});
assert.equal(isCancelledOrderWithShippingLoss(preDispatchCancelled), false);
const preCancelPnl = calculateOrderProfitLoss(preDispatchCancelled, settings);
assert.equal(preCancelPnl.loss, 0);
assert.equal(preCancelPnl.net, 0);
assert.equal(preCancelPnl.carrierFees, 0);
assert.equal(preCancelPnl.productCost, 0);
assert.equal(calculateOrderShippingAndFees(preDispatchCancelled, settings), 0);

// Post-dispatch cancelled order (waybill issued & not refunded) STILL records shipping loss
const postDispatchCancelled = makeOrder({
  id: 'ord-cancel-post',
  status: 'ملغي',
  paymentStatus: 'مرتجع',
  waybillNumber: '940933999',
  shippingAndInsuranceDeducted: true,
  date: '2026-12-03T13:00:00.000Z',
  shippingFee: 100,
  productPrice: 649,
  productCost: 517.5,
  totalPrice: 750
});
assert.equal(isCancelledOrderWithShippingLoss(postDispatchCancelled), true);
const postCancelPnl = calculateOrderProfitLoss(postDispatchCancelled, settings);
assert.ok(postCancelPnl.loss > 0, 'Post-dispatch cancelled order must record carrier loss');
assert.ok(postCancelPnl.net < 0);

// Cancelled order with waybill whose shipping points were refunded incurs 0 loss
const refundedCancelled = makeOrder({
  ...postDispatchCancelled,
  id: 'ord-cancel-refunded',
  shippingPointsRefundedAt: '2026-12-03T14:00:00.000Z'
});
assert.equal(isCancelledOrderWithShippingLoss(refundedCancelled), false);
assert.equal(calculateOrderProfitLoss(refundedCancelled, settings).net, 0);

// 8) In-transit unpaid order (تم_الارسال + بانتظار الدفع) reports carrierFees (133.59) but 0 realized profit until paid/collected
const inTransitDec3 = makeOrder({
  id: 'ord-transit-dec3',
  status: 'تم_الارسال',
  paymentStatus: 'بانتظار الدفع',
  waybillNumber: '940933931',
  date: '2026-12-03T10:00:00.000Z',
  productPrice: 649,
  productCost: 517.5,
  shippingFee: 105,
  isManualShippingOverride: true,
  insuranceFee: 5.18,
  vatValue: 16.41,
  inspectionFee: 7,
  includeInspectionFee: true,
  inspectionFeePaidByCustomer: true,
  totalPrice: 760,
  totalAmountOverride: 760
});
const inTransitPnl = calculateOrderProfitLoss(inTransitDec3, settings);
assert.equal(inTransitPnl.profit, 0, 'Unpaid in-transit order must not recognize profit before payment');
assert.equal(inTransitPnl.loss, 0);
assert.equal(inTransitPnl.net, 0);
assert.equal(inTransitPnl.carrierFees, 133.59, 'Dispatched in-transit order must still report carrier fees');

const dec3Trend = buildDailyTrend([inTransitDec3, preDispatchCancelled], settings, 'all');
assert.equal(dec3Trend.length, 1);
assert.equal(dec3Trend[0].count, 2);
assert.equal(dec3Trend[0].sales, 760);
assert.equal(dec3Trend[0].carrierFees, 133.59);
assert.equal(dec3Trend[0].profit, 0);

// Once collected/paid, the same order recognizes +108.91 net profit
const collectedDec3 = makeOrder({
  ...inTransitDec3,
  id: 'ord-collected-dec3',
  status: 'تم_التحصيل',
  paymentStatus: 'مدفوع'
});
const collectedDec3Pnl = calculateOrderProfitLoss(collectedDec3, settings);
assert.equal(collectedDec3Pnl.net, 108.91);

console.log('Order analytics tests passed.');
