import assert from 'node:assert/strict';
import {
  appendShippingTimeline,
  buildEventKey,
  deriveDeliveryAttemptsCount,
  getEventAt,
  hasBostaShipmentBeenPickedUp,
  mapBostaStatus,
  mapTurboStatus,
  shouldApplyShippingUpdate,
} from '../utils/shippingStatus';

const baseUpdate = {
  carrier: 'bosta',
  externalStatus: 'Delivered',
  externalCode: 45,
  internalStatus: mapBostaStatus('Delivered', 45),
  eventAt: '2026-09-09T10:00:00.000Z',
  receivedAt: '2026-09-09T10:01:00.000Z',
  trackingNumber: 'B-123',
  externalId: 'delivery-123',
  source: 'webhook' as const,
};

assert.equal(mapBostaStatus('Delivered', 45), 'تم_توصيلها');
assert.equal(mapBostaStatus('In Transit', 40), 'تم_الارسال');
assert.equal(mapBostaStatus('Returned', 46), 'مرتجع');
assert.equal(mapTurboStatus(3, 'Delivered'), 'تم_توصيلها');
assert.equal(mapTurboStatus(6, 'In transit'), 'قيد_الشحن');
assert.equal(mapTurboStatus(10, 'Failed'), 'فشل_التوصيل');

const turboReturnFixture = {
  order_number: 751123,
  status: 5,
  order_price: 7525,
  order_type: 2,
  return_reason: 'Customer Refused',
  delay_reason: 'Mobile Closed',
  mission_code: 123456,
  is_order: 0,
  remote_order_id: '11223344',
  return_status: 0,
  captain_name: 'Mohamed Ahmed',
  captain_number1: '01000000000',
  captain_number2: '01100000000',
};
assert.equal(mapTurboStatus(turboReturnFixture.status), 'مرتجع');
assert.equal(turboReturnFixture.return_reason, 'Customer Refused');
assert.equal(turboReturnFixture.remote_order_id, '11223344');

const eventKey = buildEventKey(baseUpdate);
assert.equal(shouldApplyShippingUpdate({}, baseUpdate, eventKey), true);
assert.equal(shouldApplyShippingUpdate({ lastShippingEventKey: eventKey }, baseUpdate, eventKey), false);
assert.equal(
  shouldApplyShippingUpdate({ lastShippingEventAt: '2026-09-09T11:00:00.000Z' }, baseUpdate, eventKey),
  false,
);
assert.equal(
  shouldApplyShippingUpdate({ lastShippingEventAt: '2026-09-09T09:00:00.000Z' }, baseUpdate, eventKey),
  true,
);

const firstTimeline = appendShippingTimeline({}, baseUpdate, eventKey);
assert.equal(firstTimeline.length, 1);
assert.equal(appendShippingTimeline({ shipmentTimeline: firstTimeline }, baseUpdate, eventKey).length, 1);
assert.equal(
  appendShippingTimeline(
    { shipmentTimeline: firstTimeline },
    { ...baseUpdate, externalStatus: 'Out for delivery', externalCode: 40 },
    buildEventKey({ ...baseUpdate, externalStatus: 'Out for delivery', externalCode: 40 }),
  ).length,
  2,
);

// deriveDeliveryAttemptsCount checks
assert.equal(
  deriveDeliveryAttemptsCount({
    timeline: [
      { value: 'Pickup requested', code: 10, date: '2026-12-03T10:00:00Z', done: true },
      { value: 'Picked up', code: 20, date: '2026-12-03T12:00:00Z', done: true },
      { value: 'Out for delivery', code: 40, done: false },
    ],
    status: 'تم_الارسال',
    stateCode: 20,
    stateValue: 'Picked up',
  }),
  0,
  'Pickup requested + Picked up must yield 0 carrier delivery attempts',
);

assert.equal(
  deriveDeliveryAttemptsCount({
    timeline: [
      { value: 'Pickup requested', code: 10, date: '2026-12-03T10:00:00Z', done: true },
      { value: 'Out for delivery', code: 40, date: '2026-12-04T09:00:00Z', done: true },
      { value: 'Delivered', code: 45, date: '2026-12-04T15:00:00Z', done: true },
    ],
    status: 'تم_توصيلها',
    stateCode: 45,
    stateValue: 'Delivered',
  }),
  1,
  'Out for delivery immediately followed by Delivered counts as 1 attempt round, not 2',
);

assert.equal(
  deriveDeliveryAttemptsCount({
    timeline: [
      { value: 'Out for delivery', code: 40, date: '2026-12-04T09:00:00Z', done: true },
      { value: 'Action required', code: 48, date: '2026-12-04T14:00:00Z', done: true },
      { value: 'Out for delivery', code: 40, date: '2026-12-05T09:30:00Z', done: true },
    ],
    status: 'تم_الارسال',
    stateCode: 40,
    stateValue: 'Out for delivery',
  }),
  2,
  'Second Out for delivery round after Action required counts as 2 attempts',
);

assert.equal(
  deriveDeliveryAttemptsCount({
    explicitCount: 3,
    timeline: [{ value: 'Pickup requested', code: 10, date: '2026-12-03T10:00:00Z', done: true }],
    previousCount: 1,
  }),
  3,
  'Explicit carrier count overrides lower timeline/previous count',
);

// Official Bosta numeric timeStamp parsing (ms & seconds)
assert.equal(getEventAt({ timeStamp: 1675867725432 }), new Date(1675867725432).toISOString());
assert.equal(getEventAt({ timeStamp: 1675867725 }), new Date(1675867725 * 1000).toISOString());
assert.equal(getEventAt({ timeStamp: '1700000000000' }), new Date(1700000000000).toISOString());

// Delivery type branching on stateCode === 45
assert.equal(mapBostaStatus('Delivered', 45, { deliveryType: 'EXCHANGE' }), 'تم_الاستبدال');
assert.equal(mapBostaStatus('Delivered', 45, { deliveryType: 30 }), 'تم_الاستبدال');
assert.equal(mapBostaStatus('Delivered', 45, { deliveryType: 'CUSTOMER_RETURN_PICKUP' }), 'مرتجع');
assert.equal(mapBostaStatus('Delivered', 45, { deliveryType: 25 }), 'مرتجع');
assert.equal(mapBostaStatus('Delivered', 45, { deliveryType: 'SEND' }), 'تم_توصيلها');

// stateCode === 49 separation before vs after pickup
assert.equal(hasBostaShipmentBeenPickedUp({ status: 'تم_الارسال', bostaStatusCode: 10, shipmentTimeline: [{ externalCode: 10 }] }), false);
assert.equal(hasBostaShipmentBeenPickedUp({ status: 'تم_الارسال', bostaDeliveryId: 'del_1', bostaTrackingNumber: '940123' }), false);
assert.equal(hasBostaShipmentBeenPickedUp({ status: 'تم_الارسال', waybillNumber: '190040820' }), true);
assert.equal(hasBostaShipmentBeenPickedUp({ status: 'تم_الارسال', bostaStatusCode: 21 }), true);
assert.equal(mapBostaStatus('Canceled', 49, { hasPickedUp: false }), 'ملغي');
assert.equal(mapBostaStatus('Canceled', 49, { hasPickedUp: true }), 'مرتجع');

console.log('shipping-status tests: OK');

