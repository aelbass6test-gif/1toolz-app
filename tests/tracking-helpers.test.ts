import assert from 'node:assert/strict';
import {
  buildCustomerWhatsAppMessage,
  extractNormalizedTimeline,
  extractTrackingSummary,
  formatArabicPromiseDate,
  getOrderCarrierExceptionAlert,
  resolveOrderAttemptsInfo,
  translateBostaExceptionCode,
  translateBostaExceptionReason,
  translateCarrierStatus,
} from '../utils/trackingHelpers';

// 1. Exact Bosta payload shape matching the user's screenshot (value + date + done)
const bostaTrackPayload = {
  _id: 'bosta_deliv_123456',
  trackingNumber: '940933931',
  state: { value: 'Pickup requested', code: 10 },
  cod: 760,
  attemptsCount: 1,
  starName: 'أحمد محمد',
  starPhone: '01099887766',
  currentHub: { name: 'مخزن كفر الشيخ' },
  allowToOpenPackage: true,
  updatedAt: '2026-12-03T19:54:19.405Z',
  timeline: [
    { value: 'Pickup requested', code: 10, date: '2026-12-03T19:54:19.405Z', done: true },
    { value: 'Picked up', code: 20, done: false },
    { value: 'In transit', code: 24, done: false },
    { value: 'Out for delivery', code: 40, done: false },
    { value: 'Delivered', code: 45, done: false },
  ],
};

const timeline = extractNormalizedTimeline(bostaTrackPayload);
assert.equal(timeline.length, 5);
assert.equal(timeline[0].arabicLabel, 'تم طلب الاستلام (تجهيز البوليصة)');
assert.equal(timeline[0].done, true);
assert.ok(timeline[0].formattedDate && !timeline[0].formattedDate.includes('T19:54:19'));
assert.equal(timeline[1].arabicLabel, 'تم استلام الشحنة من التاجر');
assert.equal(timeline[1].done, false);
assert.equal(timeline[2].arabicLabel, 'في الطريق / قيد الفرز');
assert.equal(timeline[3].arabicLabel, 'خرجت الشحنة مع المندوب للتوصيل');
assert.equal(timeline[4].arabicLabel, 'تم تسليم الشحنة للعميل بنجاح');

// 2. Local webhook timeline events merge cleanly without duplicating completed carrier steps
const mergedTimeline = extractNormalizedTimeline(bostaTrackPayload, [
  {
    eventKey: 'ev-1',
    externalStatus: 'Pickup requested',
    externalCode: 10,
    eventAt: '2026-12-03T19:54:19.405Z',
  },
  {
    eventKey: 'ev-2',
    externalStatus: 'Action required',
    externalCode: 48,
    reason: 'العميل لم يرد على الهاتف',
    eventAt: '2026-12-04T10:00:00.000Z',
  },
]);
assert.equal(mergedTimeline.length, 6, 'Duplicate pickup event skipped while new postponement reason merged');
assert.equal(mergedTimeline[5].reason, 'العميل لم يرد على الهاتف');
assert.equal(mergedTimeline[5].tone, 'warning');

// 3. Summary extraction reads courier, hub, attempts, cod, delivery ID, and internal status match
const summary = extractTrackingSummary(bostaTrackPayload, {
  id: 'ord-727764',
  orderNumber: '727764',
  status: 'تم_الارسال',
} as any);
assert.equal(summary.status.arabic, 'تم طلب الاستلام (تجهيز البوليصة)');
assert.equal(summary.status.stage, 1);
assert.equal(summary.courierName, 'أحمد محمد');
assert.equal(summary.courierPhone, '01099887766');
assert.equal(summary.currentLocation, 'مخزن كفر الشيخ');
assert.equal(summary.attemptsCount, 1);
assert.equal(summary.codAmount, 760);
assert.equal(summary.bostaDeliveryId, 'bosta_deliv_123456');
assert.equal(summary.expectedInternalStatus, 'قيد_التنفيذ');

// 4. Delivered & Returned translations map to proper tones and final stage 4
assert.equal(translateCarrierStatus('Delivered', 45).tone, 'success');
assert.equal(translateCarrierStatus('Delivered', 45).stage, 4);
assert.equal(translateCarrierStatus('Returned to business', 47).tone, 'danger');
assert.equal(translateCarrierStatus('Returned to business', 47).stage, 4);
assert.equal(translateCarrierStatus('Out for delivery', 40).stage, 3);

// 5. WhatsApp template builders include waybill, link, COD, and courier phone when relevant
const outMsg = buildCustomerWhatsAppMessage('out_for_delivery', {
  customerName: 'عبده سعيد',
  orderNumber: '727764',
  trackingNumber: '940933931',
  trackingUrl: 'https://bosta.co/tracking-shipment/?track=940933931',
  carrierDisplayName: 'بوسطة (Bosta)',
  totalPrice: 760,
  storeName: 'دكتور الصنعة',
  courierPhone: '01099887766',
});
assert.ok(outMsg.includes('#727764'));
assert.ok(outMsg.includes('940933931'));
assert.ok(outMsg.includes('760'));
assert.ok(outMsg.includes('01099887766'));

// 6. extractTrackingSummary derives attempts from timeline when explicit attemptsCount omitted
const timelineOnlyTrack = extractTrackingSummary(
  {
    state: { value: 'Pickup requested', code: 10 },
    timeline: [
      { value: 'Pickup requested', code: 10, date: '2026-12-03T19:54:19.405Z', done: true },
      { value: 'Out for delivery', code: 40, done: false },
    ],
  },
  { id: 'ord-1', status: 'تم_الارسال' } as any
);
assert.equal(timelineOnlyTrack.attemptsCount, 0);

// 7. resolveOrderAttemptsInfo avoids faking 1/3 and switches cleanly between calls and carrier attempts
const preDispatchNoCalls = resolveOrderAttemptsInfo({
  id: 'ord-pre-1',
  status: 'في_انتظار_المكالمة',
  shippingCompany: 'بوسطة',
  callAttempts: [],
} as any);
assert.equal(preDispatchNoCalls.mode, 'calls');
assert.equal(preDispatchNoCalls.count, 0);

const preDispatchTwoCalls = resolveOrderAttemptsInfo({
  id: 'ord-pre-2',
  status: 'في_انتظار_المكالمة',
  shippingCompany: 'بوسطة',
  callAttempts: [{ id: '1' }, { id: '2' }],
} as any);
assert.equal(preDispatchTwoCalls.mode, 'calls');
assert.equal(preDispatchTwoCalls.count, 2);

const shippedPickupOnly = resolveOrderAttemptsInfo({
  id: 'ord-ship-0',
  status: 'تم_الارسال',
  shippingCompany: 'بوسطة',
  waybillNumber: '940933931',
  bostaStatusCode: 10,
} as any);
assert.equal(shippedPickupOnly.mode, 'carrier');
assert.equal(shippedPickupOnly.count, 0);

const shippedTwoAttempts = resolveOrderAttemptsInfo({
  id: 'ord-ship-2',
  status: 'تم_الارسال',
  shippingCompany: 'بوسطة',
  waybillNumber: '940933931',
  deliveryAttempts: 2,
} as any);
assert.equal(shippedTwoAttempts.mode, 'carrier');
assert.equal(shippedTwoAttempts.count, 2);

const codSheetAttempts = resolveOrderAttemptsInfo({
  id: 'ord-ship-sheet',
  status: 'مرتجع',
  shippingCompany: 'بوسطة',
  codOperations: { attemptsCount: 3 },
} as any);
assert.equal(codSheetAttempts.mode, 'carrier');
assert.equal(codSheetAttempts.count, 3);

// 8. translateBostaExceptionReason translates English Bosta exception reasons to Arabic
assert.equal(
  translateBostaExceptionReason('Customer postponed'),
  'العميل طلب تأجيل موعد الاستلام'
);
assert.equal(
  translateBostaExceptionReason('Phone switched off'),
  'هاتف العميل مغلق'
);
assert.equal(
  translateBostaExceptionReason('العميل طلب التأجيل ليوم الخميس'),
  'العميل طلب التأجيل ليوم الخميس'
);

// 9. extractTrackingSummary extracts translatedExceptionReason, deliveryPromiseDate, receiver & address fields
const exceptionSummary = extractTrackingSummary(
  {
    _id: 'bosta_exc_999',
    trackingNumber: '940999888',
    state: { value: 'Waiting for customer action', code: 48, exceptionReason: 'Customer postponed' },
    deliveryPromiseDate: '2026-12-06T10:00:00.000Z',
    attemptsCount: 2,
    cod: 850,
    receiver: {
      firstName: 'محمود',
      lastName: 'عبدالله',
      phone: '01012345678',
      secondPhone: '01122334455',
    },
    dropOffAddress: {
      firstLine: 'شارع التحرير - الدقي - الجيزة',
    },
  },
  { id: 'ord-exc-1', status: 'تم_الارسال' } as any
);
assert.equal(exceptionSummary.translatedExceptionReason, 'العميل طلب تأجيل موعد الاستلام');
assert.equal(exceptionSummary.deliveryPromiseDate, '2026-12-06T10:00:00.000Z');
assert.ok(exceptionSummary.formattedPromiseDate && exceptionSummary.formattedPromiseDate.length > 0);
assert.equal(exceptionSummary.receiverName, 'محمود عبدالله');
assert.equal(exceptionSummary.receiverPhone, '01012345678');
assert.equal(exceptionSummary.receiverSecondPhone, '01122334455');
assert.equal(exceptionSummary.dropOffAddressLine, 'شارع التحرير - الدقي - الجيزة');

// 10. getOrderCarrierExceptionAlert detects active exception + promise date + urgent 2/3 pre-return warning
const activeExceptionAlert = getOrderCarrierExceptionAlert({
  id: 'ord-alert-1',
  status: 'تم_الارسال',
  shippingCompany: 'بوسطة',
  waybillNumber: '940999888',
  deliveryAttempts: 2,
  bostaReason: 'Customer postponed',
  bostaPromiseDate: '2026-12-06T10:00:00.000Z',
} as any);
assert.equal(activeExceptionAlert.hasAlert, true);
assert.equal(activeExceptionAlert.reasonText, 'العميل طلب تأجيل موعد الاستلام');
assert.ok(activeExceptionAlert.promiseDateText);
assert.equal(activeExceptionAlert.isUrgentBeforeReturn, true);
assert.equal(activeExceptionAlert.attemptsCount, 2);

const deliveredOrderAlert = getOrderCarrierExceptionAlert({
  id: 'ord-alert-2',
  status: 'تم_التوصيل',
  shippingCompany: 'بوسطة',
  waybillNumber: '940999888',
  deliveryAttempts: 2,
  bostaReason: 'Customer postponed',
} as any);
assert.equal(deliveredOrderAlert.hasAlert, false);

// 11. Official Bosta exceptionCode translation, DD-MM-YYYY promise dates, OTP confirmation, & COD diff
assert.equal(translateBostaExceptionCode(1)?.arabic, 'العميل لا يرد على الهاتف');
assert.equal(translateBostaExceptionCode(6)?.categoryLabel, 'تأجيل عميل');
assert.ok(formatArabicPromiseDate('23-02-2027').length > 0);

const otpAndCodSummary = extractTrackingSummary(
  {
    _id: 'bosta_otp_1',
    trackingNumber: '55443322',
    type: 'EXCHANGE',
    isConfirmedDelivery: true,
    cod: 480,
    state: { value: 'Delivered', code: 45 },
  },
  {
    id: 'ord-otp-1',
    status: 'تم_الاستبدال',
    totalPrice: 500,
    bostaWebhookCollectedCod: 480,
    bostaWebhookCodDiff: -20,
    bostaIsConfirmedDelivery: true,
    bostaDeliveryType: 'EXCHANGE',
  } as any
);
assert.equal(otpAndCodSummary.isConfirmedDelivery, true);
assert.equal(otpAndCodSummary.deliveryType, 'EXCHANGE');
assert.equal(otpAndCodSummary.webhookCollectedCod, 480);
assert.equal(otpAndCodSummary.webhookCodDiff, -20);

const codeOnlyAlert = getOrderCarrierExceptionAlert({
  id: 'ord-exc-code-only',
  status: 'مؤجل',
  shippingCompany: 'بوسطة',
  bostaExceptionCode: 9,
} as any);
assert.equal(codeOnlyAlert.hasAlert, true);
assert.equal(codeOnlyAlert.exceptionCode, 9);
assert.equal(codeOnlyAlert.exceptionCategoryLabel, 'توفير كاش');
assert.equal(codeOnlyAlert.reasonText, 'مبلغ التحصيل غير متوفر مع العميل حالياً');

console.log('tracking-helpers tests passed');


