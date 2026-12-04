import assert from 'node:assert/strict';
import type { Order, Settings } from '../types';
import { generateOrdersReportHTML } from '../utils/reportGenerator';

const settings = {
  storeName: 'متجر تجريبي',
  enableInspection: true,
  inspectionFee: 7,
  enableInsurance: true,
  insuranceFeePercent: 1,
  enableFlexShip: false,
  flexShipFee: 150,
  flexShipCompanyFee: 50,
  customization: {
    primaryColor: '#4f46e5',
    footerText: 'شكراً لتعاملكم',
  },
  shippingFees: { 'القاهرة': 100 },
  companySpecificFees: {
    بوسطة: {
      useCustomFees: true,
      baseShippingFee: 100,
      insuranceFeePercent: 1,
      inspectionFee: 7,
      codFeePercent: 1,
      codThreshold: 0,
      shippingVatRate: 0.14,
      returnFeePercent: 100,
      enableFlexShip: true,
      flexShipFee: 150,
      flexShipCompanyFee: 50,
    },
  },
} as unknown as Settings;

// Pre-dispatch order with customer-paid inspection + FlexShip fee must report 0 (never -7 or -57)
const preDispatchOrder = {
  id: 'ord-17',
  orderNumber: '17',
  customerName: 'عبده سعيد',
  customerPhone: '01000000000',
  customerAddress: 'القاهرة',
  governorate: 'القاهرة',
  shippingCompany: 'بوسطة',
  shippingFee: 100,
  productPrice: 1575,
  productCost: 1251,
  totalPrice: 1680,
  includeInspectionFee: true,
  inspectionFeePaidByCustomer: true,
  enableFlexShip: true,
  flexShipFeePaidByCustomer: true,
  status: 'قيد_التنفيذ',
  paymentStatus: 'بانتظار الدفع',
  date: '2026-12-03T12:00:00.000Z',
  items: [{ productId: 'p1', name: 'ماكينة لحام', price: 1575, cost: 1251, quantity: 1 }],
} as unknown as Order;

const html = generateOrdersReportHTML([preDispatchOrder], settings, 'متجر تجريبي');

assert.equal(html.includes('>-7<'), false, 'Pre-dispatch order must not show negative -7 shipping cost');
assert.equal(html.includes('>-57<'), false, 'Pre-dispatch order must not show negative -57 shipping cost');
assert.equal(html.includes('لم يُرسل للشحن'), true, 'Pre-dispatch order should indicate it has not been shipped yet');

// Unpaid in-transit order (تم_الارسال + بانتظار الدفع) must show estimated shipping cost (126.59) but 0 ج.م net profit (never +108.91 before payment)
const unpaidInTransitOrder = {
  id: 'ord-transit-1',
  orderNumber: '18',
  customerName: 'عبده سعيد',
  customerPhone: '01000000000',
  customerAddress: 'كفر الشيخ',
  governorate: 'كفر الشيخ',
  shippingCompany: 'بوسطة',
  waybillNumber: '940933931',
  shippingFee: 105,
  isManualShippingOverride: true,
  insuranceFee: 5.18,
  vatValue: 16.41,
  inspectionFee: 7,
  codFee: 0,
  productPrice: 649,
  productCost: 517.5,
  totalPrice: 760,
  totalAmountOverride: 760,
  includeInspectionFee: true,
  inspectionFeePaidByCustomer: true,
  status: 'تم_الارسال',
  paymentStatus: 'بانتظار الدفع',
  date: '2026-12-03T12:00:00.000Z',
  items: [{ productId: 'p2', name: 'دريل اكس باور 12 فولت 1 بطارية', price: 649, cost: 517.5, quantity: 1 }],
} as unknown as Order;

const transitHtml = generateOrdersReportHTML([unpaidInTransitOrder], settings, 'متجر تجريبي');
assert.equal(transitHtml.includes('126.59'), true, 'Dispatched in-transit order must still display estimated shipping cost');
assert.equal(transitHtml.includes('+108.91'), false, 'Unpaid in-transit order must not show positive realized profit before payment');
assert.equal(transitHtml.includes('>0 ج.م<'), true, 'Unpaid in-transit order must show 0 ج.م net profit until paid');

console.log('Report generator tests passed.');
