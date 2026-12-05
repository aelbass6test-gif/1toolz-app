import assert from 'node:assert/strict';
import type { Order } from '../types';
import {
  archiveOrderPreservingStatus,
  canManagerUnlockCarrierStatus,
  canSendOrderConfirmation,
  getOrderCarrierActions,
  hasRecordedConfirmationTrail,
  isCarrierWaybillStatusLocked,
  isOrderArchived,
  isOrderTerminalStatus,
  isSheetImportedOrder,
  isSheetLockedOrder,
  shouldShowConfirmationBadge,
  unarchiveOrderRestoringStatus,
} from '../utils/orderActionRules';

const baseOrder = (overrides: Partial<Order> = {}): Order =>
  ({
    id: 'ord-test-1',
    orderNumber: '727760',
    customerName: 'عميل تجريبي',
    customerPhone: '01012345678',
    customerAddress: 'القاهرة',
    governorate: 'القاهرة',
    items: [],
    productPrice: 1550,
    shippingFee: 100,
    totalPrice: 1650,
    status: 'في_انتظار_المكالمة',
    paymentStatus: 'بانتظار الدفع',
    date: '2026-12-01T10:00:00.000Z',
    ...overrides,
  }) as Order;

// 1) Bosta Sheet Import - Collected (تم التحصيل)
const sheetCollected = baseOrder({
  id: 'bst-1',
  orderNumber: 'BST-632137',
  platform: 'bosta_sheet_import',
  status: 'تم_التحصيل',
  paymentStatus: 'مدفوع',
  waybillNumber: '2657632137',
  bostaTrackingNumber: '2657632137',
  shippingCompany: 'بوسطة',
  codPayoutBatchId: 'batch-1',
});

assert.equal(isSheetImportedOrder(sheetCollected), true);
assert.equal(isSheetLockedOrder(sheetCollected), true);
assert.equal(isOrderTerminalStatus(sheetCollected), true);
assert.equal(shouldShowConfirmationBadge(sheetCollected), false);
assert.equal(canSendOrderConfirmation(sheetCollected), false);

const sheetCollectedActions = getOrderCarrierActions(sheetCollected);
assert.deepEqual(sheetCollectedActions, {
  hasShipment: true,
  isSheetLocked: true,
  isSheetImported: true,
  isTerminal: true,
  canDispatchToCarrier: false,
  canSyncWithCarrier: false,
  canCancelCarrierShipment: false,
  canPrintShippingWaybill: false,
  canEditCarrierShipment: false,
  canTrackCarrierShipment: true,
  canSendCarrierTrackingNotification: false,
  canStartExchangeOrReturn: false,
});

// 2) Bosta Sheet Import - Returned (مرتجع)
const sheetReturned = baseOrder({
  id: 'bst-2',
  orderNumber: 'BST-727760',
  platform: 'bosta_sheet_import',
  status: 'مرتجع',
  paymentStatus: 'مرتجع',
  waybillNumber: '2774727760',
  bostaTrackingNumber: '2774727760',
  shippingCompany: 'بوسطة',
  codPayoutBatchId: 'batch-1',
});

assert.equal(isSheetImportedOrder(sheetReturned), true);
assert.equal(isSheetLockedOrder(sheetReturned), true);
assert.equal(shouldShowConfirmationBadge(sheetReturned), false);
assert.equal(canSendOrderConfirmation(sheetReturned), false);
assert.equal(getOrderCarrierActions(sheetReturned).canCancelCarrierShipment, false);
assert.equal(getOrderCarrierActions(sheetReturned).canPrintShippingWaybill, false);
assert.equal(getOrderCarrierActions(sheetReturned).canSyncWithCarrier, false);
assert.equal(getOrderCarrierActions(sheetReturned).canTrackCarrierShipment, true);

// 3) Regular Order Settled via COD Payout Batch (codPayoutBatchId)
const batchSettledManual = baseOrder({
  id: 'ord-settled',
  status: 'تم_التوصيل',
  paymentStatus: 'مدفوع',
  waybillNumber: '190040821',
  bostaTrackingNumber: '190040821',
  codPayoutBatchId: 'payout-batch-9',
});

assert.equal(isSheetImportedOrder(batchSettledManual), false);
assert.equal(isSheetLockedOrder(batchSettledManual), true);
assert.equal(shouldShowConfirmationBadge(batchSettledManual), false);
assert.equal(canSendOrderConfirmation(batchSettledManual), false);
assert.equal(getOrderCarrierActions(batchSettledManual).canCancelCarrierShipment, false);
assert.equal(getOrderCarrierActions(batchSettledManual).canSyncWithCarrier, false);
assert.equal(getOrderCarrierActions(batchSettledManual).canPrintShippingWaybill, false);

// 4) Non-sheet Terminal Orders (تم التوصيل / مرتجع / ملغي / مدفوعة / مؤرشف)
for (const terminalStatus of ['تم_التوصيل', 'مرتجع', 'ملغي', 'مدفوعة', 'مؤرشف'] as const) {
  const terminalOrder = baseOrder({
    status: terminalStatus,
    waybillNumber: '190040822',
    shippingCompany: 'بوسطة',
  });
  assert.equal(isOrderTerminalStatus(terminalOrder), true, `Expected terminal for ${terminalStatus}`);
  assert.equal(shouldShowConfirmationBadge(terminalOrder), false, `Badge hidden for ${terminalStatus}`);
  assert.equal(canSendOrderConfirmation(terminalOrder), false, `Confirm hidden for ${terminalStatus}`);
  const actions = getOrderCarrierActions(terminalOrder);
  assert.equal(actions.canDispatchToCarrier, false);
  assert.equal(actions.canSyncWithCarrier, false);
  assert.equal(actions.canCancelCarrierShipment, false);
  assert.equal(actions.canPrintShippingWaybill, false);
  assert.equal(actions.canEditCarrierShipment, false);
  assert.equal(actions.canSendCarrierTrackingNotification, false);
  assert.equal(actions.canTrackCarrierShipment, true);
}

const deliveredOrderActions = getOrderCarrierActions(
  baseOrder({ status: 'تم_التوصيل', waybillNumber: '190040829' }),
);
assert.equal(deliveredOrderActions.canStartExchangeOrReturn, true);

const cancelledOrderActions = getOrderCarrierActions(
  baseOrder({ status: 'ملغي', waybillNumber: '190040830' }),
);
assert.equal(cancelledOrderActions.canStartExchangeOrReturn, false);

// 5) Active Open Dispatched Order (تم_الارسال + waybill)
const openDispatched = baseOrder({
  status: 'تم_الارسال',
  waybillNumber: '190040820',
  bostaTrackingNumber: '190040820',
  shippingCompany: 'بوسطة',
});

assert.equal(isOrderTerminalStatus(openDispatched), false);
assert.equal(shouldShowConfirmationBadge(openDispatched), false);
assert.equal(canSendOrderConfirmation(openDispatched), false);
assert.deepEqual(getOrderCarrierActions(openDispatched), {
  hasShipment: true,
  isSheetLocked: false,
  isSheetImported: false,
  isTerminal: false,
  canDispatchToCarrier: false,
  canSyncWithCarrier: true,
  canCancelCarrierShipment: true,
  canPrintShippingWaybill: true,
  canEditCarrierShipment: true,
  canTrackCarrierShipment: true,
  canSendCarrierTrackingNotification: true,
  canStartExchangeOrReturn: true,
});

// 6) In-Progress Order (قيد_التنفيذ) without vs with waybill
const inProgressNoWaybill = baseOrder({ status: 'قيد_التنفيذ' });
assert.equal(shouldShowConfirmationBadge(inProgressNoWaybill), true);
assert.equal(canSendOrderConfirmation(inProgressNoWaybill), false);
assert.equal(getOrderCarrierActions(inProgressNoWaybill).canDispatchToCarrier, true);
assert.equal(getOrderCarrierActions(inProgressNoWaybill).canPrintShippingWaybill, true);

const inProgressWithWaybill = baseOrder({
  status: 'قيد_التنفيذ',
  waybillNumber: '940933931',
  bostaTrackingNumber: '940933931',
});
assert.equal(shouldShowConfirmationBadge(inProgressWithWaybill), false);
assert.equal(canSendOrderConfirmation(inProgressWithWaybill), false);
assert.equal(getOrderCarrierActions(inProgressWithWaybill).canDispatchToCarrier, false);
assert.equal(getOrderCarrierActions(inProgressWithWaybill).canSyncWithCarrier, true);

// 7) Pre-dispatch Confirmation Statuses & Confirmed/Remote States
const waitingOrder = baseOrder({ status: 'في_انتظار_المكالمة' });
assert.equal(shouldShowConfirmationBadge(waitingOrder), true);
assert.equal(canSendOrderConfirmation(waitingOrder), true);
assert.equal(getOrderCarrierActions(waitingOrder).canDispatchToCarrier, true);

const underReviewOrder = baseOrder({ status: 'جاري_المراجعة' });
assert.equal(shouldShowConfirmationBadge(underReviewOrder), true);
assert.equal(canSendOrderConfirmation(underReviewOrder), true);

const confirmedOrder = baseOrder({ status: 'مؤكد' });
assert.equal(shouldShowConfirmationBadge(confirmedOrder), true);
assert.equal(canSendOrderConfirmation(confirmedOrder), false);

const remoteConfirmed = baseOrder({
  status: 'جاري_المراجعة',
  confirmItSync: { status: 'sent', sentAt: '2026-12-01T10:05:00.000Z', remoteStatus: 'Confirmed' },
});
assert.equal(shouldShowConfirmationBadge(remoteConfirmed), true);
assert.equal(canSendOrderConfirmation(remoteConfirmed), false);

const remoteCancelled = baseOrder({
  status: 'في_انتظار_المكالمة',
  confirmItSync: { status: 'sent', sentAt: '2026-12-01T10:05:00.000Z', remoteStatus: 'اتلغى' },
});
assert.equal(shouldShowConfirmationBadge(remoteCancelled), true);
assert.equal(canSendOrderConfirmation(remoteCancelled), false);
assert.equal(getOrderCarrierActions(remoteCancelled).canDispatchToCarrier, false);

const stuckInProgressRemoteCancelled = baseOrder({
  status: 'قيد_التنفيذ',
  confirmItSync: { status: 'sent', sentAt: '2026-12-01T10:05:00.000Z', remoteStatus: 'cancelled' },
});
assert.equal(getOrderCarrierActions(stuckInProgressRemoteCancelled).canDispatchToCarrier, false);

// 8) Pre-dispatch cancelled order (no waybill) MUST still show current confirmation status badge, without allowing re-send
const preDispatchCancelledOrder = baseOrder({
  status: 'ملغي',
  waybillNumber: '',
});
assert.equal(shouldShowConfirmationBadge(preDispatchCancelledOrder), true);
assert.equal(canSendOrderConfirmation(preDispatchCancelledOrder), false);

// 9) Dispatched order with recorded confirmation history preserves read-only confirmation badge
const dispatchedWithConfirmTrail = baseOrder({
  status: 'تم_الارسال',
  waybillNumber: '940933931',
  bostaTrackingNumber: '940933931',
  confirmItSync: { status: 'sent', sentAt: '2026-12-01T10:05:00.000Z', remoteStatus: 'Confirmed' },
});
assert.equal(hasRecordedConfirmationTrail(dispatchedWithConfirmTrail), true);
assert.equal(shouldShowConfirmationBadge(dispatchedWithConfirmTrail), true);
assert.equal(canSendOrderConfirmation(dispatchedWithConfirmTrail), false);

// 10) Archiving or soft-deleting an order moves it to archive while preserving its exact status
const activeReviewOrder = baseOrder({
  id: 'ord-arch-1',
  status: 'جاري_المراجعة',
});
assert.equal(isOrderArchived(activeReviewOrder), false);

const archivedReviewOrder = archiveOrderPreservingStatus(activeReviewOrder, 'archived', '2026-12-03T16:20:00.000Z');
assert.equal(isOrderArchived(archivedReviewOrder), true);
assert.equal(archivedReviewOrder.status, 'جاري_المراجعة', 'Archiving must preserve current order status');
assert.equal(archivedReviewOrder.archiveReason, 'archived');

const softDeletedOrder = archiveOrderPreservingStatus(
  baseOrder({ id: 'ord-del-1', status: 'ملغي' }),
  'deleted',
  '2026-12-03T16:21:00.000Z'
);
assert.equal(isOrderArchived(softDeletedOrder), true);
assert.equal(softDeletedOrder.status, 'ملغي', 'Soft-deleted order keeps its status inside archive');
assert.equal(softDeletedOrder.archiveReason, 'deleted');

const restoredReviewOrder = unarchiveOrderRestoringStatus(archivedReviewOrder, '2026-12-03T16:22:00.000Z');
assert.equal(isOrderArchived(restoredReviewOrder), false);
assert.equal(restoredReviewOrder.status, 'جاري_المراجعة');

// 11) Carrier waybill status lock & manager-only unlock permission
assert.equal(isCarrierWaybillStatusLocked(waitingOrder), false, 'Order without waybill is not locked');
assert.equal(isCarrierWaybillStatusLocked(openDispatched), true, 'Dispatched order with waybill is locked against manual status edit');
assert.equal(isCarrierWaybillStatusLocked(sheetCollected), false, 'Sheet-reconciled order uses sheet lock rather than waybill lock');

assert.equal(canManagerUnlockCarrierStatus(null, { id: 'store-1' }), true, 'Local single-owner mode can unlock');
assert.equal(canManagerUnlockCarrierStatus({ isAdmin: true }, { id: 'store-1' }), true, 'Platform admin can unlock');
assert.equal(canManagerUnlockCarrierStatus({ ownedStoreIds: ['store-1'] }, { id: 'store-1' }), true, 'Store owner can unlock');
assert.equal(canManagerUnlockCarrierStatus({ stores: [{ id: 'store-1' }] }, { id: 'store-1' }), true, 'Store manager can unlock');
assert.equal(
  canManagerUnlockCarrierStatus({ isAdmin: false, ownedStoreIds: [], stores: [] }, { id: 'store-1' }),
  false,
  'Regular employee cannot unlock carrier waybill status'
);
assert.equal(
  canManagerUnlockCarrierStatus({ isAdmin: true, isEmployeeSession: true }, { id: 'store-1' }),
  false,
  'Employee session cannot unlock carrier waybill status'
);

// 12) Dispatched order with Akked confirmation history preserves read-only confirmation badge
const dispatchedWithAkkedTrail = baseOrder({
  status: 'تم_الارسال',
  waybillNumber: '940933999',
  bostaTrackingNumber: '940933999',
  akkedSync: { status: 'sent', sentAt: '2026-12-01T10:05:00.000Z', remoteStatus: 'confirmed' },
});
assert.equal(hasRecordedConfirmationTrail(dispatchedWithAkkedTrail), true);
assert.equal(shouldShowConfirmationBadge(dispatchedWithAkkedTrail), true);
assert.equal(canSendOrderConfirmation(dispatchedWithAkkedTrail), false);

console.log('Order action rules tests passed.');

