import assert from 'node:assert/strict';
import {
  applyAkkedInboundState,
  buildAkkedPayload,
  formatAkkedE164Phone,
  isAkkedEnabled,
  mergePreservedAkkedSecrets,
  normalizeAkkedRemoteStatus,
  redactAkkedForStorefrontSettings,
  resolveAkkedConfigFromSettings,
  verifyAkkedWebhookSecret,
} from '../utils/akked';
import {
  getActiveConfirmationProvider,
  getEnabledConfirmationProviders,
  isAkkedProviderEnabled,
} from '../utils/confirmit';
import { handleAkked } from '../cloudflare-worker/src/akked';

// 1) Phone formatting & status normalization
assert.equal(formatAkkedE164Phone('01050511791'), '+201050511791');
assert.equal(formatAkkedE164Phone('0512345678'), '+966512345678');
assert.equal(formatAkkedE164Phone('00201122334455'), '+201122334455');

assert.equal(normalizeAkkedRemoteStatus('confirmed'), 'confirmed');
assert.equal(normalizeAkkedRemoteStatus('تم التأكيد'), 'confirmed');
assert.equal(normalizeAkkedRemoteStatus('اتأكد'), 'confirmed');
assert.equal(normalizeAkkedRemoteStatus('cancelled'), 'cancelled');
assert.equal(normalizeAkkedRemoteStatus('إلغاء'), 'cancelled');
assert.equal(normalizeAkkedRemoteStatus('address_updated'), 'address_updated');
assert.equal(normalizeAkkedRemoteStatus('تعديل العنوان'), 'address_updated');
assert.equal(normalizeAkkedRemoteStatus('not confirmed'), 'pending');
assert.equal(normalizeAkkedRemoteStatus('بانتظار التأكيد'), 'pending');

// 2) Provider precedence & enabled detection
const multiSettings: any = {
  confirmItConfig: { isActive: true, storeKey: 'ci-key-123' },
  akkedIntegration: { isActive: true, apiKey: 'ak_live_123456789' },
  whatsappConfig: { isActive: true, accessToken: 'wa-tok', phoneNumberId: '12345' },
};
assert.equal(isAkkedEnabled(multiSettings), true);
assert.equal(isAkkedProviderEnabled(multiSettings), true);
assert.deepEqual(getEnabledConfirmationProviders(multiSettings), [
  'Confirm It',
  'Akked',
  'WhatsApp API',
]);
assert.equal(getActiveConfirmationProvider(multiSettings), 'Confirm It');

const akkedPrimarySettings: any = {
  confirmItConfig: { isActive: false, storeKey: 'ci-key-123' },
  akkedIntegration: { isActive: true, apiKey: 'ak_live_123456789' },
  whatsappConfig: { isActive: true, accessToken: 'wa-tok', phoneNumberId: '12345' },
};
assert.deepEqual(getEnabledConfirmationProviders(akkedPrimarySettings), [
  'Akked',
  'WhatsApp API',
]);
assert.equal(getActiveConfirmationProvider(akkedPrimarySettings), 'Akked');

// 3) Payload builder
const builtPayload = buildAkkedPayload(
  'order.completed',
  {
    id: 'ord-1',
    orderNumber: '727800',
    customerName: 'محمد علي',
    customerPhone: '01099887766',
    totalPrice: 950,
    governorate: 'القاهرة',
    city: 'مدينة نصر',
    customerAddress: 'شارع عباس العقاد',
    items: [{ name: 'حذاء رياضي', quantity: 2, price: 425 }],
  },
  { storeName: 'متجر التجربة', language: 'ar', templateKey: 'order_confirmation' },
);
assert.equal(builtPayload.to, '+201099887766');
assert.equal(builtPayload.template_key, 'order_confirmation');
assert.equal(builtPayload.parameters.order_number, '727800');
assert.equal(builtPayload.parameters.total, '950 EGP');

// 4) Workflow transitions (confirm -> auto-create bosta, pre-pickup cancel, picked-up cancel protection)
const akkedCfg = resolveAkkedConfigFromSettings({
  akkedIntegration: {
    isActive: true,
    apiKey: 'ak_live_test123',
    confirmedStatus: 'قيد_التنفيذ',
    cancelledStatus: 'ملغي',
    autoCreateBostaOnConfirm: true,
  },
});
const confirmState = applyAkkedInboundState(
  {
    id: 'ord-ak-1',
    orderNumber: '88001',
    status: 'جاري_المراجعة',
    shippingCompany: 'بوسطة',
  },
  { status: 'confirmed', message_id: 'msg-1' },
  akkedCfg,
  '2026-12-04T10:00:00.000Z',
);
assert.equal(confirmState.changed, true);
assert.equal(confirmState.appliedAction, 'order.confirmed');
assert.equal(confirmState.updatedOrder.status, 'قيد_التنفيذ');
assert.equal(confirmState.updatedOrder.confirmedVia, 'Akked WhatsApp');
assert.equal(confirmState.updatedOrder.akkedSync?.remoteStatus, 'confirmed');
assert.equal(confirmState.shouldAutoCreateBosta, true);

const prePickupCancelState = applyAkkedInboundState(
  {
    id: 'ord-ak-2',
    orderNumber: '88002',
    status: 'قيد_التنفيذ',
    shippingCompany: 'بوسطة',
    waybillNumber: '44556677',
    bostaTrackingNumber: '44556677',
    bostaDeliveryId: 'deliv-88002',
    shippingStatus: 'Pickup requested',
  },
  { status: 'cancelled' },
  akkedCfg,
  '2026-12-04T10:05:00.000Z',
);
assert.equal(prePickupCancelState.changed, true);
assert.equal(prePickupCancelState.appliedAction, 'order.cancelled');
assert.equal(prePickupCancelState.updatedOrder.status, 'ملغي');
assert.equal(prePickupCancelState.updatedOrder.cancelledVia, 'Akked WhatsApp');
assert.equal(prePickupCancelState.shouldAutoCancelCarrier, true);

const pickedUpCancelState = applyAkkedInboundState(
  {
    id: 'ord-ak-3',
    orderNumber: '88003',
    status: 'تم_الارسال',
    shippingCompany: 'بوسطة',
    waybillNumber: '44556688',
    bostaTrackingNumber: '44556688',
    bostaStateCode: 24,
    shippingStatus: 'Picked up from business',
  },
  { status: 'cancelled' },
  akkedCfg,
  '2026-12-04T10:10:00.000Z',
);
assert.equal(pickedUpCancelState.rejectedAlreadyPickedUp, true);
assert.equal(pickedUpCancelState.updatedOrder.status, 'تم_الارسال');

const addressUpdateState = applyAkkedInboundState(
  {
    id: 'ord-ak-4',
    orderNumber: '88004',
    status: 'جاري_المراجعة',
  },
  { status: 'address_updated', new_address: 'المعادي شارع 9' },
  akkedCfg,
  '2026-12-04T10:15:00.000Z',
);
assert.equal(addressUpdateState.appliedAction, 'order.address_updated');
assert.equal(addressUpdateState.updatedOrder.akkedSync?.remoteStatus, 'address_updated');
assert.match(String(addressUpdateState.updatedOrder.notes), /المعادي شارع 9/);

// 5) Secret redaction & preservation helpers
const redacted = redactAkkedForStorefrontSettings({
  akkedIntegration: {
    isActive: true,
    apiKey: 'ak_live_supersecret',
    callbackSecret: 'whsec_123456',
  },
  platformConfigs: {
    akked: {
      appId: 'akked',
      apiKey: 'ak_live_supersecret',
      isActive: true,
    },
  },
});
assert.equal((redacted as any).akkedIntegration.apiKey, undefined);
assert.equal((redacted as any).akkedIntegration.callbackSecret, undefined);
assert.equal((redacted as any).platformConfigs.akked.apiKey, undefined);
assert.equal((redacted as any).akkedIntegration.isActive, true);

const merged = mergePreservedAkkedSecrets(
  { akkedIntegration: { isActive: true, apiKey: '', callbackSecret: '' } },
  { akkedIntegration: { isActive: true, apiKey: 'ak_live_keep', callbackSecret: 'sec_keep' } },
);
assert.equal(merged.akkedIntegration.apiKey, 'ak_live_keep');
assert.equal(merged.akkedIntegration.callbackSecret, 'sec_keep');

assert.equal(verifyAkkedWebhookSecret('sec_ok', 'sec_ok', []), true);
assert.equal(verifyAkkedWebhookSecret('wrong', 'sec_ok', []), false);
assert.equal(verifyAkkedWebhookSecret('', 'sec_ok', []), false);

// 6) Worker handler auth & callback integration tests
const createInMemoryStoreD1 = (initialStore: any) => {
  const storeRow: Record<string, any> = {
    id: initialStore.id,
    name: initialStore.name || initialStore.id,
    subdomain: null,
    custom_domain: null,
    custom_app_domain: null,
    owner_phone: null,
    settings_json: JSON.stringify(initialStore.settings || {}),
    wallet_json: JSON.stringify(initialStore.wallet || { balance: 0, transactions: [] }),
    treasury_json: JSON.stringify(initialStore.treasury || { accounts: [], transactions: [] }),
    quotations_json: JSON.stringify(initialStore.quotations || []),
    version: 1,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  };
  const orderRows = (initialStore.orders || []).map((o: any) => ({
    id: o.id,
    store_id: initialStore.id,
    order_number: o.orderNumber,
    status: o.status,
    updated_at: o.updatedAt || '2026-12-01T00:00:00.000Z',
    data_json: JSON.stringify(o),
  }));

  const makeStatement = (sql: string, bound: any[] = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    return {
      bind: (...args: any[]) => makeStatement(sql, args),
      first: async <T = any>(): Promise<T | null> => {
        if (/FROM stores_data WHERE id = \?/i.test(q)) {
          if (bound[0] !== storeRow.id) return null;
          return { ...storeRow } as any;
        }
        return null;
      },
      all: async <T = any>(): Promise<{ results: T[] }> => {
        if (/FROM orders WHERE store_id = \?/i.test(q)) {
          return { results: orderRows.map((r) => ({ ...r })) as any };
        }
        return { results: [] };
      },
      run: async () => {
        if (/INSERT INTO stores_data/i.test(q)) {
          storeRow.settings_json = bound[6];
          storeRow.wallet_json = bound[7];
          storeRow.treasury_json = bound[8];
          storeRow.quotations_json = bound[9];
          storeRow.version = bound[10];
          storeRow.updated_at = bound[12];
        } else if (/INSERT INTO orders/i.test(q)) {
          const id = bound[1];
          const idx = orderRows.findIndex((r) => r.id === id);
          const rowObj = {
            id,
            store_id: bound[0],
            order_number: bound[2],
            status: bound[7],
            updated_at: bound[10],
            data_json: bound[12],
          };
          if (idx >= 0) orderRows[idx] = rowObj;
          else orderRows.push(rowObj);
        } else if (/UPDATE stores_data SET version/i.test(q)) {
          storeRow.version += 1;
        }
        return { success: true };
      },
    };
  };

  return {
    prepare: (sql: string) => makeStatement(sql),
    batch: async (stmts: any[]) => Promise.all(stmts.map((s) => s.run())),
    getSavedOrders: () => orderRows.map((r) => JSON.parse(r.data_json)),
    getSavedWallet: () => JSON.parse(storeRow.wallet_json),
  };
};

// Unauthenticated dispatch must return 401
const unauthSendRes = await handleAkked(
  new Request('https://app.example/api/v1/akked/send-order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ storeId: 'store-ak', order: { id: 'o1' } }),
  }),
  {},
  {} as any,
);
assert.equal(unauthSendRes.status, 401);

const akkedSecret = 'aksec_0123456789abcdef0123456789abcdef';
const akkedD1 = createInMemoryStoreD1({
  id: 'store-ak',
  name: 'Akked Store',
  settings: {
    bostaConfig: {
      apiKey: 'bosta-test-key',
      environment: 'production',
    },
    akkedIntegration: {
      isActive: true,
      apiKey: 'ak_live_abc',
      callbackSecret: akkedSecret,
      confirmedStatus: 'قيد_التنفيذ',
      cancelledStatus: 'ملغي',
      autoCreateBostaOnConfirm: true,
    },
  },
  wallet: {
    balance: 200,
    transactions: [
      {
        id: 'tx-fee-1',
        type: 'سحب',
        amount: 85,
        orderId: 'ord-ak-cancel',
        orderNumber: '99002',
        category: 'شحن',
      },
    ],
  },
  orders: [
    {
      id: 'ord-ak-confirm',
      orderNumber: '99001',
      customerPhone: '01011223344',
      shippingCompany: 'بوسطة',
      status: 'جاري_المراجعة',
      akkedSync: { status: 'sent', orderNumberSent: '99001' },
    },
    {
      id: 'ord-ak-cancel',
      orderNumber: '99002',
      customerPhone: '01055667788',
      shippingCompany: 'بوسطة',
      status: 'قيد_التنفيذ',
      waybillNumber: '55112233',
      bostaTrackingNumber: '55112233',
      bostaDeliveryId: 'del-99002',
      shippingFee: 85,
      akkedSync: { status: 'sent', orderNumberSent: '99002' },
    },
  ],
});

// Callback with wrong secret must fail 403
const badSecretCb = await handleAkked(
  new Request('https://app.example/api/v1/webhooks/akked?storeId=store-ak&token=wrong', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order_number: '99001', status: 'confirmed' }),
  }),
  {},
  akkedD1 as any,
);
assert.equal(badSecretCb.status, 403);

// Valid callback confirm invokes Bosta auto-create and persists tracking + status
let bostaCreateCalled = 0;
const validConfirmCb = await handleAkked(
  new Request(`https://app.example/api/v1/webhooks/akked?storeId=store-ak&token=${akkedSecret}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order_number: '99001', status: 'confirmed' }),
  }),
  {},
  akkedD1 as any,
  {
    createBostaDelivery: async (_order) => {
      bostaCreateCalled += 1;
      return {
        success: true,
        trackingNumber: '77665544',
        deliveryId: 'bosta-id-77665544',
      };
    },
  },
);
assert.equal(validConfirmCb.status, 200);
const confirmCbJson: any = await validConfirmCb.json();
assert.equal(confirmCbJson.success, true);
assert.equal(confirmCbJson.newStatus, 'قيد_التنفيذ');
assert.equal(bostaCreateCalled, 1);

const savedAfterConfirm = akkedD1.getSavedOrders().find((o: any) => o.id === 'ord-ak-confirm');
assert.equal(savedAfterConfirm.status, 'قيد_التنفيذ');
assert.equal(savedAfterConfirm.bostaTrackingNumber, '77665544');
assert.equal(savedAfterConfirm.waybillNumber, '77665544');
assert.equal(savedAfterConfirm.confirmedVia, 'Akked WhatsApp');

// Valid callback cancel on pre-pickup Bosta waybill refunds wallet & cancels order
const origFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = typeof input === 'string' ? input : input.toString();
  if (url.includes('/terminate')) {
    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return new Response(JSON.stringify({}), { status: 200 });
}) as any;

try {
  const akkedCancelD1 = createInMemoryStoreD1({
    id: 'store-ak-cancel',
    settings: {
      bostaConfig: { apiKey: 'bosta-key-test', environment: 'production' },
      akkedIntegration: {
        isActive: true,
        apiKey: 'ak_live_abc',
        callbackSecret: akkedSecret,
        cancelledStatus: 'ملغي',
      },
    },
    wallet: {
      balance: 200,
      transactions: [
        {
          id: 'ship_99002',
          type: 'سحب',
          amount: 85,
          orderId: 'ord-ak-cancel',
          orderNumber: '99002',
          category: 'shipping',
        },
      ],
    },
    orders: [
      {
        id: 'ord-ak-cancel',
        orderNumber: '99002',
        customerPhone: '01055667788',
        shippingCompany: 'بوسطة',
        status: 'قيد_التنفيذ',
        waybillNumber: '55112233',
        bostaTrackingNumber: '55112233',
        bostaDeliveryId: 'del-99002',
        shippingFee: 85,
        akkedSync: { status: 'sent', orderNumberSent: '99002' },
      },
    ],
  });

  const cancelCbRes = await handleAkked(
    new Request(
      `https://app.example/api/v1/webhooks/akked?storeId=store-ak-cancel&token=${akkedSecret}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_number: '99002', status: 'cancelled' }),
      },
    ),
    {},
    akkedCancelD1 as any,
  );
  assert.equal(cancelCbRes.status, 200);
  const savedCancelled = akkedCancelD1.getSavedOrders()[0];
  assert.equal(savedCancelled.status, 'ملغي');
  assert.equal(savedCancelled.cancelledVia, 'Akked WhatsApp');
  assert.equal(Boolean(savedCancelled.waybillNumber), false);
  assert.equal(akkedCancelD1.getSavedWallet().balance, 285);
} finally {
  globalThis.fetch = origFetch;
}

console.log('Akked status & workflow tests passed.');
