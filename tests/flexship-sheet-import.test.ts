import assert from 'node:assert/strict';
import type { Order, Settings } from '../types';
import {
  autoDetectSheetMapping,
  resolveSheetFlexShipOrderFields,
  runTwoWayCodAudit,
  type UploadedSheetFile
} from '../utils/codReconciliation';
import {
  calculateOrderProfitLoss,
  getEffectiveFlexShipConfig,
  getExpectedOrderWalletBreakdown,
  getOrderCollectionAmount
} from '../utils/financials';

const baseSettings: Settings = {
  storeName: 'متجر تجريبي',
  phone: '01000000000',
  address: 'القاهرة',
  enableGlobalFinancials: true,
  enableFlexShip: false,
  flexShipFee: 100,
  flexShipCompanyFee: 15,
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
  products: [],
  shippingOptions: {},
  shippingCompanies: ['بوسطة'],
  shippingCompanyFees: {
    بوسطة: {
      useCustomFees: true,
      enableFlexShip: true,
      flexShipFee: 100,
      flexShipCompanyFee: 15,
      enableInsurance: true,
      insuranceRate: 1,
      enableInspection: true,
      inspectionFee: 7,
      enableVat: true,
      shippingVatRate: 0.14
    }
  }
} as unknown as Settings;

// 1) Two-way audit merges Deliveries Export FlexShip metadata + Cash Cycles FlexShip fee breakdown
const cashCyclesFile: UploadedSheetFile = {
  id: 'file-cc-1',
  fileName: 'Cash_Cycles_Test.xlsx',
  role: 'cash_cycles',
  carrierName: 'بوسطة',
  presetId: 'bosta',
  sheetNames: ['Sheet1'],
  headers: [
    'Tracking Number',
    'Business Reference',
    'Customer Name',
    'Customer Phone',
    'State',
    'COD',
    'Shipping Fees',
    'Insurance Fees',
    'VAT',
    'Opening Package Fees',
    'Flex Ship Amount',
    'Flex Ship Fees',
    'Net Payout',
    'Cash-out ID',
    'Dropoff City'
  ],
  rows: [
    // Delivered order with FlexShip enabled in Deliveries Export (unpaid since customer paid full COD)
    {
      sheetName: 'Sheet1',
      rowIndex: 2,
      raw: {
        'Tracking Number': '2657632137',
        'Business Reference': '632137',
        'Customer Name': 'محمد على محمود',
        'Customer Phone': '01124302393',
        'State': 'Delivered',
        'COD': 1735,
        'Shipping Fees': 105,
        'Insurance Fees': 17.35,
        'VAT': 18.25,
        'Opening Package Fees': 7,
        'Flex Ship Amount': 0,
        'Flex Ship Fees': 0,
        'Net Payout': 1587.4,
        'Cash-out ID': 'CO-1001',
        'Dropoff City': 'Qena'
      }
    },
    // Returned order where customer paid 100 EGP FlexShip (Bosta took 15 EGP FlexShip Fee + 100 shipping + 26.94 VAT/other => Net Payout negative or positive)
    {
      sheetName: 'Sheet1',
      rowIndex: 3,
      raw: {
        'Tracking Number': '2774727760',
        'Business Reference': '727760',
        'Customer Name': 'أمين احمد',
        'Customer Phone': '01211300460',
        'State': 'Returned to business',
        'COD': 0,
        'Shipping Fees': 105,
        'Insurance Fees': 0,
        'VAT': 21.94,
        'Opening Package Fees': 0,
        'Flex Ship Amount': 100,
        'Flex Ship Fees': 15,
        'Net Payout': -41.94,
        'Cash-out ID': 'CO-1001',
        'Dropoff City': 'Port Said'
      }
    },
    // Returned order with direct FlexShip columns on Cash Cycles (no Deliveries Export row), Has FlexShip = FALSE
    {
      sheetName: 'Sheet1',
      rowIndex: 4,
      raw: {
        'Tracking Number': '2999000111',
        'Business Reference': '900111',
        'Customer Name': 'عميل بدون فليكس',
        'Customer Phone': '01099887766',
        'State': 'Returned to business',
        'COD': 0,
        'Shipping Fees': 85,
        'Insurance Fees': 0,
        'VAT': 11.9,
        'Opening Package Fees': 0,
        'Flex Ship Amount': 0,
        'Flex Ship Fees': 0,
        'Net Payout': -96.9,
        'Cash-out ID': 'CO-1001',
        'Dropoff City': 'Cairo',
        'Has FlexShip': 'FALSE',
        'Flex Ship Payment Status': 'FALSE',
        'Flex Ship Value': 0
      }
    },
    // Returned order where FlexShip collected > fees => positive Net Payout (+25 EGP) matched via Business Reference
    {
      sheetName: 'Sheet1',
      rowIndex: 5,
      raw: {
        'Tracking Number': '3111222333',
        'Business Reference': 'REF-POS-FLEX',
        'Customer Name': 'عميل فليكس صافي موجب',
        'Customer Phone': '01555443322',
        'State': 'Returned to business',
        'COD': 0,
        'Shipping Fees': 60,
        'Insurance Fees': 0,
        'VAT': 8.4,
        'Opening Package Fees': 0,
        'Flex Ship Amount': 100,
        'Flex Ship Fees': 6.6,
        'Net Payout': 25,
        'Cash-out ID': 'CO-1001',
        'Dropoff City': 'Giza'
      }
    }
  ],
  uploadedAt: '2026-12-03T10:00:00.000Z'
};

const deliveriesFile: UploadedSheetFile = {
  id: 'file-del-1',
  fileName: 'Deliveries_Export_Test.xlsx',
  role: 'bosta_orders',
  carrierName: 'بوسطة',
  presetId: 'bosta',
  sheetNames: ['Deliveries'],
  headers: [
    'Tracking Number',
    'Business Reference',
    'Full Name',
    'Phone',
    'State',
    'Cash On Delivery',
    'Has FlexShip',
    'Flex Ship Payment Status',
    'Flex Ship Value'
  ],
  rows: [
    {
      sheetName: 'Deliveries',
      rowIndex: 2,
      raw: {
        'Tracking Number': '2657632137',
        'Business Reference': '632137',
        'Full Name': 'محمد على محمود',
        'Phone': '01124302393',
        'State': 'Delivered',
        'Cash On Delivery': 1735,
        'Has FlexShip': 'TRUE',
        'Flex Ship Payment Status': 'FALSE',
        'Flex Ship Value': 100
      }
    },
    {
      sheetName: 'Deliveries',
      rowIndex: 3,
      raw: {
        'Tracking Number': '2774727760',
        'Business Reference': '727760',
        'Full Name': 'أمين احمد',
        'Phone': '01211300460',
        'State': 'Returned to business',
        'Cash On Delivery': 1550,
        'Has FlexShip': 'TRUE',
        'Flex Ship Payment Status': 'TRUE',
        'Flex Ship Value': 100
      }
    },
    // Different tracking number format, matched via Business Reference
    {
      sheetName: 'Deliveries',
      rowIndex: 4,
      raw: {
        'Tracking Number': 'ALT-999888',
        'Business Reference': 'REF-POS-FLEX',
        'Full Name': 'عميل فليكس صافي موجب',
        'Phone': '01555443322',
        'State': 'Returned to business',
        'Cash On Delivery': 500,
        'Has FlexShip': 'YES',
        'Flex Ship Payment Status': 'PAID',
        'Flex Ship Value': 100
      }
    }
  ],
  uploadedAt: '2026-12-03T10:00:00.000Z'
};

const mapping = autoDetectSheetMapping(cashCyclesFile.headers, null, 'bosta');

const audit = runTwoWayCodAudit({
  orders: [],
  settings: baseSettings,
  uploadedFiles: [cashCyclesFile, deliveriesFile],
  mapping,
  toleranceEgp: 5,
  graceDaysForInTransit: 5,
  matchWithStoreOrders: true,
  carrierPreset: 'bosta',
  nowMs: Date.parse('2026-12-03T12:00:00.000Z')
});

const rowDelivered = audit.sheetRows.find(r => r.trackingKey === '2657632137');
assert.ok(rowDelivered, 'Delivered row must exist in audit');
assert.equal(rowDelivered.hasFlexShip, true);
assert.equal(rowDelivered.flexShipPaid, false);
assert.equal(rowDelivered.flexShipValue, 100);

const resolvedDelivered = resolveSheetFlexShipOrderFields(rowDelivered, baseSettings);
assert.deepEqual(resolvedDelivered, {
  hasExplicitSheetSignal: true,
  enableFlexShip: true,
  flexShipFee: 100,
  flexShipCompanyFee: 15,
  flexShipFeePaidByCustomer: false
});

const rowReturnedPaid = audit.sheetRows.find(r => r.trackingKey === '2774727760');
assert.ok(rowReturnedPaid, 'Returned paid FlexShip row must exist');
assert.equal(rowReturnedPaid.hasFlexShip, true);
assert.equal(rowReturnedPaid.flexShipPaid, true);
assert.equal(rowReturnedPaid.flexShipValue, 100);
assert.equal(rowReturnedPaid.feeBreakdown?.flexShipAmount, 100);
assert.equal(rowReturnedPaid.feeBreakdown?.flexShipFees, 15);

const resolvedReturnedPaid = resolveSheetFlexShipOrderFields(rowReturnedPaid, baseSettings);
assert.deepEqual(resolvedReturnedPaid, {
  hasExplicitSheetSignal: true,
  enableFlexShip: true,
  flexShipFee: 100,
  flexShipCompanyFee: 15,
  flexShipFeePaidByCustomer: true
});

const rowNoFlex = audit.sheetRows.find(r => r.trackingKey === '2999000111');
assert.ok(rowNoFlex, 'No-FlexShip row must exist');
assert.equal(rowNoFlex.hasFlexShip, false);
assert.equal(rowNoFlex.flexShipPaid, false);

const resolvedNoFlex = resolveSheetFlexShipOrderFields(rowNoFlex, baseSettings);
assert.deepEqual(resolvedNoFlex, {
  hasExplicitSheetSignal: true,
  enableFlexShip: false,
  flexShipFee: 0,
  flexShipCompanyFee: 0,
  flexShipFeePaidByCustomer: false
});

const rowPositiveReturn = audit.sheetRows.find(r => r.trackingKey === '3111222333');
assert.ok(rowPositiveReturn, 'Positive return row matched via businessRefKey must exist');
assert.equal(rowPositiveReturn.hasFlexShip, true);
assert.equal(rowPositiveReturn.flexShipPaid, true);
assert.equal(rowPositiveReturn.flexShipValue, 100);
assert.equal(rowPositiveReturn.feeBreakdown?.flexShipFees, 6.6);

// 2) Financial functions on bosta_sheet_import orders must expose FlexShip config WITHOUT double-counting
const importedDeliveredOrder: Order = {
  id: 'ord-sheet-del',
  orderNumber: 'BST-632137',
  platform: 'bosta_sheet_import',
  customerName: 'محمد على محمود',
  customerPhone: '01124302393',
  customerAddress: 'Qena',
  governorate: 'قنا',
  shippingArea: 'قنا',
  productName: 'ماكينة',
  weight: 1,
  discount: 0,
  preparationStatus: 'جاهز',
  items: [{ productId: 'p1', name: 'ماكينة', quantity: 1, price: 1575, cost: 1251, weight: 1 }],
  productPrice: 1575,
  productCost: 1251,
  shippingFee: 147.6,
  totalPrice: 1735,
  totalAmountOverride: 1735,
  status: 'تم_التحصيل',
  paymentStatus: 'مدفوع',
  shippingCompany: 'بوسطة',
  waybillNumber: '2657632137',
  bostaTrackingNumber: '2657632137',
  sheetFeeBillingMode: 'carrier_all_inclusive',
  codPayoutNetReceived: 1587.4,
  enableFlexShip: resolvedDelivered.enableFlexShip,
  flexShipFee: resolvedDelivered.flexShipFee,
  flexShipCompanyFee: resolvedDelivered.flexShipCompanyFee,
  flexShipFeePaidByCustomer: resolvedDelivered.flexShipFeePaidByCustomer,
  date: '2026-11-12T10:00:00.000Z'
};

assert.deepEqual(getEffectiveFlexShipConfig(importedDeliveredOrder, baseSettings), {
  enabled: true,
  flexShipFee: 100,
  flexShipCompanyFee: 15
});

// Even if FlexShip were flagged paid on a delivered all-inclusive sheet order, COD & P&L must NOT double-add flexShipFee
const deliveredPaidEdgeCase: Order = {
  ...importedDeliveredOrder,
  flexShipFeePaidByCustomer: true
};
assert.equal(getOrderCollectionAmount(deliveredPaidEdgeCase, baseSettings, 'cod'), 1735);
const deliveredPnl = calculateOrderProfitLoss(deliveredPaidEdgeCase, baseSettings);
assert.equal(deliveredPnl.netRevenue, 1735);
assert.equal(deliveredPnl.carrierFees, 147.6);
assert.equal(deliveredPnl.net, Math.round((1735 - 147.6 - 1251) * 100) / 100);

// 3) Returned order with FlexShip Paid on Cash Cycles (negative Net Payout -41.94 EGP after FlexShip credit)
const importedReturnedPaidOrder: Order = {
  id: 'ord-sheet-ret-paid',
  orderNumber: 'BST-727760',
  platform: 'bosta_sheet_import',
  customerName: 'أمين احمد',
  customerPhone: '01211300460',
  customerAddress: 'Port Said',
  governorate: 'بورسعيد',
  shippingArea: 'بورسعيد',
  productName: 'ماكينة',
  weight: 1,
  discount: 0,
  preparationStatus: 'جاهز',
  items: [{ productId: 'p1', name: 'ماكينة', quantity: 1, price: 1550, cost: 1251, weight: 1 }],
  productPrice: 1550,
  productCost: 1251,
  shippingFee: 41.94,
  totalPrice: 0,
  totalAmountOverride: 0,
  status: 'مرتجع',
  paymentStatus: 'مرتجع',
  shippingCompany: 'بوسطة',
  waybillNumber: '2774727760',
  bostaTrackingNumber: '2774727760',
  sheetFeeBillingMode: 'carrier_all_inclusive',
  codPayoutNetReceived: -41.94,
  enableFlexShip: resolvedReturnedPaid.enableFlexShip,
  flexShipFee: resolvedReturnedPaid.flexShipFee,
  flexShipCompanyFee: resolvedReturnedPaid.flexShipCompanyFee,
  flexShipFeePaidByCustomer: resolvedReturnedPaid.flexShipFeePaidByCustomer,
  date: '2026-11-12T10:00:00.000Z'
};

assert.deepEqual(getEffectiveFlexShipConfig(importedReturnedPaidOrder, baseSettings), {
  enabled: true,
  flexShipFee: 100,
  flexShipCompanyFee: 15
});
const returnedPaidPnl = calculateOrderProfitLoss(importedReturnedPaidOrder, baseSettings);
// Must NOT subtract 100 twice or force negative loss into profit
assert.equal(returnedPaidPnl.carrierFees, 41.94);
assert.equal(returnedPaidPnl.loss, 41.94);
assert.equal(returnedPaidPnl.profit, 0);
assert.equal(returnedPaidPnl.net, -41.94);

const returnedPaidWallet = getExpectedOrderWalletBreakdown(importedReturnedPaidOrder, baseSettings);
assert.equal(returnedPaidWallet.isSheetAllInclusive, true);
assert.equal(returnedPaidWallet.expectedNet, -41.94);

// 4) Returned order with positive Net Payout (+25 EGP because FlexShip collected 100 > fees 75)
const importedPositiveReturnOrder: Order = {
  id: 'ord-sheet-ret-pos',
  orderNumber: 'BST-3111222333',
  platform: 'bosta_sheet_import',
  customerName: 'عميل فليكس صافي موجب',
  customerPhone: '01555443322',
  customerAddress: 'Giza',
  governorate: 'الجيزة',
  shippingArea: 'الجيزة',
  productName: 'ماكينة',
  weight: 1,
  discount: 0,
  preparationStatus: 'جاهز',
  items: [{ productId: 'p1', name: 'ماكينة', quantity: 1, price: 500, cost: 300, weight: 1 }],
  productPrice: 500,
  productCost: 300,
  shippingFee: 0,
  totalPrice: 0,
  totalAmountOverride: 0,
  status: 'مرتجع',
  paymentStatus: 'مدفوع',
  shippingCompany: 'بوسطة',
  waybillNumber: '3111222333',
  bostaTrackingNumber: '3111222333',
  sheetFeeBillingMode: 'carrier_all_inclusive',
  codPayoutNetReceived: 25,
  enableFlexShip: true,
  flexShipFee: 100,
  flexShipCompanyFee: 6.6,
  flexShipFeePaidByCustomer: true,
  date: '2026-11-12T10:00:00.000Z'
};

const posReturnPnl = calculateOrderProfitLoss(importedPositiveReturnOrder, baseSettings);
assert.equal(posReturnPnl.profit, 25);
assert.equal(posReturnPnl.loss, 0);
assert.equal(posReturnPnl.net, 25);

// 5) Sheet order without FlexShip explicitly disabled must still return enabled: false even if carrier default has FlexShip enabled
const importedNoFlexOrder: Order = {
  ...importedDeliveredOrder,
  id: 'ord-sheet-noflex',
  enableFlexShip: undefined,
  flexShipFee: undefined,
  flexShipCompanyFee: undefined,
  flexShipFeePaidByCustomer: undefined
};
assert.deepEqual(getEffectiveFlexShipConfig(importedNoFlexOrder, baseSettings), {
  enabled: false,
  flexShipFee: 0,
  flexShipCompanyFee: 0
});

console.log('FlexShip sheet import & P&L tests passed.');
