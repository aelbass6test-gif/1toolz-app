import assert from 'node:assert/strict';
import {
  applyConfirmItRemoteState,
  canAutoSyncConfirmItStatuses,
  CONFIRMIT_GENERIC_CANCEL_REASON,
  enrichConfirmItRemoteOrderDetail,
  extractConfirmItCancellationReason,
  extractConfirmItHelpRequest,
  fetchConfirmItDashboardOrdersMap,
  getActiveConfirmationProvider,
  hasPendingConfirmItOrders,
  isConfirmItLoginOrRedirectResponse,
  isConfirmItTerminalOrderStatus,
  isWhatsAppApiEnabled,
  markConfirmItAutoSyncAttempt,
  mergePreservedConfirmItSecrets,
  normalizeConfirmItStatus,
  redactConfirmItForStorefrontSettings,
  redactConfirmItSessionCookieForClient,
  resolveConfirmItConfigFromSettings,
  resolveOrderConfirmationState,
  timingSafeSecretEqual,
  withConfirmItAutoSyncLock,
} from '../utils/confirmit';
import { buildOrder360Dossier } from '../utils/orderOperations360';
import { cancelPrePickupWaybillAndRefund } from '../utils/carrierPrePickupCancel';
import { handleConfirmIt } from '../cloudflare-worker/src/confirmit';

assert.equal(normalizeConfirmItStatus('Confirmed'), 'confirmed');
assert.equal(normalizeConfirmItStatus('CONFIRMED'), 'confirmed');
assert.equal(normalizeConfirmItStatus('أكد'), 'confirmed');
assert.equal(normalizeConfirmItStatus('تم التأكيد'), 'confirmed');
assert.equal(normalizeConfirmItStatus('Pending'), 'pending');
assert.equal(normalizeConfirmItStatus('بانتظار التأكيد'), 'pending');
assert.equal(normalizeConfirmItStatus('لم يتم تأكيد الطلب'), 'pending');
assert.equal(normalizeConfirmItStatus('لم يؤكد العميل'), 'pending');
assert.equal(normalizeConfirmItStatus('not yet confirmed'), 'pending');
assert.equal(normalizeConfirmItStatus('not_confirmed'), 'pending');
assert.equal(normalizeConfirmItStatus('اتأكد'), 'confirmed');
assert.equal(normalizeConfirmItStatus('مستني'), 'pending');
assert.equal(normalizeConfirmItStatus('Cancelled'), 'cancelled');
assert.equal(normalizeConfirmItStatus('اتلغى'), 'cancelled');
assert.equal(normalizeConfirmItStatus('اتلغي'), 'cancelled');
assert.equal(normalizeConfirmItStatus('Unreachable'), 'unreachable');
assert.equal(normalizeConfirmItStatus('مبيردش'), 'unreachable');
assert.equal(isConfirmItTerminalOrderStatus('ملغي'), true);
assert.equal(isConfirmItTerminalOrderStatus('مؤرشف'), true);
assert.equal(isConfirmItTerminalOrderStatus('مؤكد'), false);

// Active confirmation provider & WhatsApp API gating tests
assert.equal(isWhatsAppApiEnabled({ whatsappConfig: { isActive: true } as any }), false);
assert.equal(isWhatsAppApiEnabled({ whatsappConfig: { isActive: false, accessToken: 'tok', phoneNumberId: '123' } as any }), false);
assert.equal(isWhatsAppApiEnabled({ whatsappConfig: { isActive: true, accessToken: 'tok', phoneNumberId: '123' } as any }), true);
assert.equal(
  getActiveConfirmationProvider({
    confirmItConfig: { isActive: true, storeKey: 'store-key-123' },
    whatsappConfig: { isActive: true, accessToken: 'tok', phoneNumberId: '123' } as any,
  }),
  'Confirm It',
);
assert.equal(
  getActiveConfirmationProvider({
    confirmItConfig: { isActive: false, storeKey: 'store-key-123' },
    whatsappConfig: { isActive: false, accessToken: 'tok' } as any,
  }),
  null,
);

// Confirm It workflow parity tests (status transitions, auditLogs, notes, Bosta auto-create)
const defaultWorkflow = resolveConfirmItConfigFromSettings({
  confirmItConfig: { isActive: true, storeKey: 'abc123' },
});
assert.equal(defaultWorkflow.confirmedStatus, 'قيد_التنفيذ');
assert.equal(defaultWorkflow.cancelledStatus, 'ملغي');
assert.equal(defaultWorkflow.autoCreateBostaOnConfirm, true);

const confirmedRes = applyConfirmItRemoteState(
  { id: 'ord-1', orderNumber: '727763', status: 'جاري_المراجعة', shippingCompany: 'بوسطة' },
  { id: 101, status: 'اتأكد', responded_at: '2026-12-02T10:00:00.000Z' },
  defaultWorkflow,
  '2026-12-02T10:01:00.000Z',
  '727763',
  0,
);
assert.equal(confirmedRes.changed, true);
assert.equal(confirmedRes.updatedOrder.status, 'قيد_التنفيذ');
assert.equal(confirmedRes.updatedOrder.confirmedVia, 'Confirm It');
assert.equal(confirmedRes.shouldAutoCreateBosta, true);
assert.equal(Array.isArray(confirmedRes.updatedOrder.auditLogs), true);
assert.equal(confirmedRes.updatedOrder.auditLogs.length, 1);
assert.match(String(confirmedRes.updatedOrder.notes), /Confirm It/);

const customWorkflow = resolveConfirmItConfigFromSettings({
  confirmItConfig: {
    isActive: true,
    storeKey: 'abc123',
    confirmedStatus: 'مؤكد',
    cancelledStatus: 'مؤجل',
    autoCreateBostaOnConfirm: false,
  },
});
const customConfirmRes = applyConfirmItRemoteState(
  { id: 'ord-2', orderNumber: '727764', status: 'في_انتظار_المكالمة' },
  { id: 102, status: 'Confirmed' },
  customWorkflow,
  '2026-12-02T10:02:00.000Z',
  '727764',
  1,
);
assert.equal(customConfirmRes.updatedOrder.status, 'مؤكد');
assert.equal(customConfirmRes.shouldAutoCreateBosta, false);

const cancelRes = applyConfirmItRemoteState(
  { id: 'ord-3', orderNumber: '727765', status: 'جاري_المراجعة' },
  { id: 103, status: 'اتلغى', cancellation_reason: 'غيّر رأيه' },
  defaultWorkflow,
  '2026-12-02T10:03:00.000Z',
  '727765',
  2,
);
assert.equal(cancelRes.updatedOrder.status, 'ملغي');
assert.equal(cancelRes.updatedOrder.cancelledVia, 'Confirm It');
assert.equal(cancelRes.updatedOrder.cancellationReason, 'غيّر رأيه');

const dispatchedCancelRes = applyConfirmItRemoteState(
  { id: 'ord-4', orderNumber: '727766', status: 'تم_الارسال', waybillNumber: '190040820' },
  { id: 104, status: 'اتلغى' },
  defaultWorkflow,
  '2026-12-02T10:04:00.000Z',
  '727766',
  3,
);
assert.equal(dispatchedCancelRes.updatedOrder.status, 'تم_الارسال');
assert.equal(dispatchedCancelRes.preservedCarrierIncrement, 1);
assert.equal(dispatchedCancelRes.updatedOrder.auditLogs.length, 1);

assert.equal(hasPendingConfirmItOrders([
  { confirmItSync: { status: 'sent' } },
]), true);
assert.equal(hasPendingConfirmItOrders([
  { confirmItSync: { status: 'already_exists', remoteStatus: 'pending' } },
]), true);
assert.equal(hasPendingConfirmItOrders([
  { confirmItSync: { status: 'sent', remoteStatus: 'Confirmed' } },
]), false);
assert.equal(hasPendingConfirmItOrders([
  { confirmItSync: { status: 'sent', remoteStatus: 'ملغي' } },
]), false);
assert.equal(hasPendingConfirmItOrders([
  { confirmItSync: { status: 'failed' } },
]), false);

const storage = new Map<string, string>();
let lockHeld = false;
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
    navigator: {
      locks: {
        request: async (_name: string, options: { ifAvailable?: boolean }, callback: (lock: object | null) => Promise<boolean>) => {
          if (lockHeld && options.ifAvailable) return callback(null);
          lockHeld = true;
          try { return await callback({}); } finally { lockHeld = false; }
        },
      },
    },
  },
});
const start = 1_000_000;
assert.equal(canAutoSyncConfirmItStatuses('store-a', start), true);
markConfirmItAutoSyncAttempt('store-a', start);
assert.equal(canAutoSyncConfirmItStatuses('store-a', start + 59_999), false);
assert.equal(canAutoSyncConfirmItStatuses('store-a', start + 60_000), true);
let lockTaskCount = 0;
let releaseTask!: () => void;
const blockedTask = new Promise<void>((resolve) => { releaseTask = resolve; });
const firstPull = withConfirmItAutoSyncLock('store-a', async () => { lockTaskCount++; await blockedTask; }, {}, start + 60_000);
assert.equal(await withConfirmItAutoSyncLock('store-a', async () => { lockTaskCount++; }, {}, start + 60_000), false);
releaseTask();
assert.equal(await firstPull, true);
assert.equal(lockTaskCount, 1);
assert.equal(await withConfirmItAutoSyncLock('store-a', async () => { lockTaskCount++; }, {}, start + 60_001), false);
assert.equal(await withConfirmItAutoSyncLock('store-a', async () => { lockTaskCount++; }, { force: true }, start + 60_001), true);
assert.equal(lockTaskCount, 2);
delete (globalThis as any).window;

// 1) Webhook auth & tokenized callback execution tests
let databaseCalls = 0;
const missingTokenCallback = await handleConfirmIt(
  new Request('https://app.example/api/v1/confirmit/callback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ store_id: 'store-a', order_number: '727761', event: 'cancel' }),
  }),
  {},
  { prepare: () => { databaseCalls += 1; throw new Error('D1 should not be accessed without token'); } } as any,
);
assert.equal(missingTokenCallback.status, 401);
assert.equal(databaseCalls, 0);

// Minimal in-memory D1 mock supporting getStoreDataFromD1 + saveStoreDataToD1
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
          const updated = JSON.parse(bound[12]);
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
          void updated;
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
  };
};

const webhookSecret = 'sec_0123456789abcdef0123456789abcdef';
const mockD1 = createInMemoryStoreD1({
  id: 'store-wh',
  name: 'Test Store',
  settings: {
    confirmItConfig: {
      isActive: true,
      storeKey: 'c54d1570e49d46569',
      callbackSecret: webhookSecret,
      autoCreateBostaOnConfirm: false,
    },
  },
  orders: [
    {
      id: 'order-727764',
      orderNumber: '727764',
      customerPhone: '01050511791',
      status: 'جاري_المراجعة',
      confirmItSync: { status: 'sent', orderNumberSent: '727764' },
    },
  ],
});

const wrongTokenCallback = await handleConfirmIt(
  new Request('https://app.example/api/v1/webhooks/confirmit?storeId=store-wh&token=wrong_secret', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order_number: '727764', status: 'Confirmed' }),
  }),
  {},
  mockD1 as any,
);
assert.equal(wrongTokenCallback.status, 403);

const validCallback = await handleConfirmIt(
  new Request(`https://app.example/api/v1/webhooks/confirmit?storeId=store-wh&token=${webhookSecret}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order_number: '727764', status: 'اتأكد' }),
  }),
  {},
  mockD1 as any,
);
assert.equal(validCallback.status, 200);
const validCallbackJson: any = await validCallback.json();
assert.equal(validCallbackJson.success, true);
assert.equal(validCallbackJson.newStatus, 'قيد_التنفيذ');
const updatedSavedOrder = mockD1.getSavedOrders()[0];
assert.equal(updatedSavedOrder.status, 'قيد_التنفيذ');
assert.equal(updatedSavedOrder.confirmedVia, 'Confirm It');
assert.equal(Array.isArray(updatedSavedOrder.auditLogs) && updatedSavedOrder.auditLogs.length === 1, true);

// 2) Login/Redirect/HTML detection tests
assert.equal(
  isConfirmItLoginOrRedirectResponse(
    new Response('', { status: 302, headers: { Location: '/login/?next=/api/brands/x/orders/' } }),
  ),
  true,
);
assert.equal(
  isConfirmItLoginOrRedirectResponse(new Response('Unauthorized', { status: 401 })),
  true,
);
assert.equal(
  isConfirmItLoginOrRedirectResponse(
    new Response('<!DOCTYPE html><html><body>Login</body></html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }),
    '<!DOCTYPE html><html><body>Login</body></html>',
  ),
  true,
);
assert.equal(
  isConfirmItLoginOrRedirectResponse(
    new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }),
    '[]',
  ),
  false,
);

// 3) Redaction, secret preservation, and constant-time equality tests
assert.equal(timingSafeSecretEqual('abc123', 'abc123'), true);
assert.equal(timingSafeSecretEqual('abc123', 'abc124'), false);
assert.equal(timingSafeSecretEqual('', 'abc123'), false);

const rawSettings: any = {
  storeName: 'Demo',
  confirmItConfig: {
    isActive: true,
    storeKey: 'c54d1570e49d46569',
    endpointUrl: 'https://www.confirmit-eg.com/api/brands/c54d1570e49d46569/orders/',
    sessionCookie: 'sessionid=supersecret; csrftoken=csrf123',
    sessionConnectedEmail: 'owner@example.com',
    callbackSecret: 'cb_secret_123',
  },
  platformConfigs: {
    confirmit: { appId: 'confirmit', isActive: true, apiKey: 'c54d1570e49d46569' },
  },
};

const storefrontSafe = redactConfirmItForStorefrontSettings(rawSettings);
assert.equal(storefrontSafe.confirmItConfig.isActive, true);
assert.equal('storeKey' in storefrontSafe.confirmItConfig, false);
assert.equal('endpointUrl' in storefrontSafe.confirmItConfig, false);
assert.equal('sessionCookie' in storefrontSafe.confirmItConfig, false);
assert.equal('callbackSecret' in storefrontSafe.confirmItConfig, false);
assert.equal('apiKey' in storefrontSafe.platformConfigs.confirmit, false);

const clientSafe = redactConfirmItSessionCookieForClient(rawSettings);
assert.equal('sessionCookie' in clientSafe.confirmItConfig, false);
assert.equal(clientSafe.confirmItConfig.sessionConnected, true);
assert.equal(clientSafe.confirmItConfig.sessionConnectedEmail, 'owner@example.com');
assert.equal(clientSafe.confirmItConfig.callbackSecret, 'cb_secret_123');

const mergedAfterBrowserSave = mergePreservedConfirmItSecrets(
  {
    ...clientSafe,
    confirmItConfig: {
      ...clientSafe.confirmItConfig,
      confirmedStatus: 'مؤكد',
    },
  },
  rawSettings,
);
assert.equal(mergedAfterBrowserSave.confirmItConfig.sessionCookie, 'sessionid=supersecret; csrftoken=csrf123');
assert.equal(mergedAfterBrowserSave.confirmItConfig.callbackSecret, 'cb_secret_123');
assert.equal(mergedAfterBrowserSave.confirmItConfig.confirmedStatus, 'مؤكد');

// 4) Pre-pickup Bosta waybill cancellation + auto-terminate + wallet/points refund + stuck order healing
const prePickupBostaOrder = {
  id: 'ord-pre-pickup-1',
  orderNumber: '727770',
  status: 'تم_الارسال',
  shippingCompany: 'بوسطة',
  waybillNumber: '940933955',
  bostaTrackingNumber: '940933955',
  bostaDeliveryId: 'bosta_del_55',
  bostaStatusCode: 10,
  shippingAndInsuranceDeducted: true,
  inspectionFeeDeducted: true,
  confirmItSync: { status: 'sent', orderNumberSent: '727770' },
};
const prePickupCancelTransition = applyConfirmItRemoteState(
  prePickupBostaOrder,
  { id: 201, status: 'تم الإلغاء', cancellation_reason: 'مش عاوز الأوردر' },
  defaultWorkflow,
  '2026-12-04T11:00:00.000Z',
  '727770',
  10,
);
assert.equal(prePickupCancelTransition.changed, true);
assert.equal(prePickupCancelTransition.updatedOrder.status, 'ملغي');
assert.equal(prePickupCancelTransition.shouldAutoCancelCarrier, true);

const storeWithWalletDeductions: any = {
  id: 'store-wh',
  settings: {
    bostaConfig: { apiKey: 'bosta_test_key', environment: 'production' },
  },
  wallet: {
    balance: 872.11,
    transactions: [
      { id: 'ship_ord-pre-pickup-1', type: 'سحب', amount: 100, category: 'shipping', status: 'completed', orderId: 'ord-pre-pickup-1', orderNumber: '727770' },
      { id: 'vat_ord-pre-pickup-1', type: 'سحب', amount: 15.71, category: 'vat', status: 'completed', orderId: 'ord-pre-pickup-1', orderNumber: '727770' },
      { id: 'insure_ord-pre-pickup-1', type: 'سحب', amount: 5.18, category: 'insurance', status: 'completed', orderId: 'ord-pre-pickup-1', orderNumber: '727770' },
      { id: 'insp_expense_ord-pre-pickup-1', type: 'سحب', amount: 7, category: 'inspection', status: 'completed', orderId: 'ord-pre-pickup-1', orderNumber: '727770' },
    ],
  },
};

const terminatedRequests: Array<{ url: string; method: string }> = [];
const mockTerminateFetch: typeof fetch = async (input: any, init?: RequestInit) => {
  terminatedRequests.push({ url: String(input), method: String(init?.method || 'GET') });
  return new Response(JSON.stringify({ success: true, message: 'Terminated' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};

const cancelAndRefundRes = await cancelPrePickupWaybillAndRefund(
  prePickupCancelTransition.updatedOrder,
  storeWithWalletDeductions,
  {
    sourceLabel: 'Confirm It Bot',
    nowIso: '2026-12-04T11:01:00.000Z',
    previousStatusBeforeCancel: 'تم_الارسال',
    fetchImpl: mockTerminateFetch,
    suffix: 'test_1',
  },
);
assert.equal(cancelAndRefundRes.terminated, true);
assert.equal(cancelAndRefundRes.carrierName, 'بوسطة');
assert.equal(cancelAndRefundRes.cancelledWaybill, '940933955');
assert.equal(cancelAndRefundRes.order.status, 'ملغي');
assert.equal(cancelAndRefundRes.order.waybillNumber, '');
assert.equal(cancelAndRefundRes.order.bostaTrackingNumber, '');
assert.equal(cancelAndRefundRes.order.bostaDeliveryId, '');
assert.equal(cancelAndRefundRes.order.bostaTerminatedBeforePickup, true);
assert.equal(cancelAndRefundRes.order.bostaStatusCode, 49);
assert.equal(cancelAndRefundRes.walletRefundedAmount, 127.89);
assert.equal(storeWithWalletDeductions.wallet.balance, 1000);
assert.equal(terminatedRequests.length, 1);
assert.match(terminatedRequests[0].url, /\/api\/v2\/deliveries\/business\/bosta_del_55\/terminate$/);
assert.equal(terminatedRequests[0].method, 'DELETE');

// Re-running refund on the same store must stay 100% idempotent
const repeatRefundRes = await cancelPrePickupWaybillAndRefund(
  cancelAndRefundRes.order,
  storeWithWalletDeductions,
  {
    sourceLabel: 'Confirm It Bot',
    nowIso: '2026-12-04T11:02:00.000Z',
    fetchImpl: mockTerminateFetch,
    suffix: 'test_repeat',
  },
);
assert.equal(repeatRefundRes.walletRefundedAmount, 0);
assert.equal(storeWithWalletDeductions.wallet.balance, 1000);

// Already picked-up Bosta shipment (bostaStatusCode: 21) must preserve status & NOT auto-cancel
const pickedUpTransition = applyConfirmItRemoteState(
  {
    ...prePickupBostaOrder,
    id: 'ord-picked-up-1',
    orderNumber: '727771',
    bostaStatusCode: 21,
  },
  { id: 202, status: 'تم الإلغاء' },
  defaultWorkflow,
  '2026-12-04T11:05:00.000Z',
  '727771',
  11,
);
assert.equal(pickedUpTransition.updatedOrder.status, 'تم_الارسال');
assert.equal(pickedUpTransition.preservedCarrierIncrement, 1);
assert.equal(pickedUpTransition.shouldAutoCancelCarrier, false);

// Stuck order with remoteStatus='cancelled' and status='قيد_التنفيذ' heals automatically on next Confirm It sync
const stuckCancelledHeal = applyConfirmItRemoteState(
  {
    id: 'ord-727762',
    orderNumber: '727762',
    status: 'قيد_التنفيذ',
    confirmItSync: { status: 'sent', remoteStatus: 'cancelled' },
  },
  { id: 203, status: 'cancelled' },
  defaultWorkflow,
  '2026-12-04T11:10:00.000Z',
  '727762',
  12,
);
assert.equal(stuckCancelledHeal.changed, true);
assert.equal(stuckCancelledHeal.updatedOrder.status, 'ملغي');
assert.equal(stuckCancelledHeal.updatedOrder.cancelledVia, 'Confirm It');

// 5) Help requested via timeline/events while order status is still pending ("مستني")
const pendingWithHelpTimeline = {
  id: 401,
  status: 'مستني',
  events: [
    { type: 'order_created', title: 'الأوردر اتعمل', created_at: '2026-12-05T05:50:00.000Z' },
    { type: 'whatsapp_sent', title: 'رسالة التأكيد اتبعتت', created_at: '2026-12-05T05:50:10.000Z' },
    { type: 'customer_help', title: 'العميل طلب مساعدة على واتساب', created_at: '2026-12-05T05:50:30.000Z' },
  ],
};
const helpDetected = extractConfirmItHelpRequest(pendingWithHelpTimeline);
assert.equal(helpDetected.helpRequested, true);
assert.equal(helpDetected.helpRequestedAt, '2026-12-05T05:50:30.000Z');
assert.match(String(helpDetected.helpMessage), /مساعدة/);

const helpTransition = applyConfirmItRemoteState(
  {
    id: 'ord-help-4',
    orderNumber: '4',
    status: 'قيد_التنفيذ',
    confirmItSync: { status: 'sent', remoteStatus: 'pending', confirmItOrderId: 401 },
  },
  pendingWithHelpTimeline,
  defaultWorkflow,
  '2026-12-05T05:51:00.000Z',
  '4',
  13,
);
assert.equal(helpTransition.changed, true);
assert.equal(helpTransition.updatedOrder.status, 'في_انتظار_المكالمة');
assert.equal(helpTransition.updatedOrder.confirmItSync.helpRequested, true);
assert.equal(helpTransition.updatedOrder.confirmItSync.remoteStatus, 'pending');
assert.match(String(helpTransition.updatedOrder.notes), /طلب العميل المساعدة/);

// 6) Two-step WhatsApp cancellation: Step 1 cancel with no reason -> Step 2 customer submits reason later
const step1Cancel = applyConfirmItRemoteState(
  {
    id: 'ord-cancel-2step',
    orderNumber: '727780',
    status: 'قيد_التنفيذ',
    confirmItSync: { status: 'sent', remoteStatus: 'pending', confirmItOrderId: 501 },
  },
  { id: 501, status: 'اتلغى', responded_at: '2026-12-05T06:00:00.000Z' },
  defaultWorkflow,
  '2026-12-05T06:00:05.000Z',
  '727780',
  14,
);
assert.equal(step1Cancel.changed, true);
assert.equal(step1Cancel.updatedOrder.status, 'ملغي');
assert.equal(step1Cancel.updatedOrder.cancellationReason, CONFIRMIT_GENERIC_CANCEL_REASON);
// Freshly cancelled order without custom reason stays eligible for short-window polling
assert.equal(
  hasPendingConfirmItOrders([step1Cancel.updatedOrder], Date.parse('2026-12-05T06:05:00.000Z')),
  true,
);

const step2LateReason = applyConfirmItRemoteState(
  step1Cancel.updatedOrder,
  {
    id: 501,
    status: 'اتلغى',
    responded_at: '2026-12-05T06:02:00.000Z',
    cancel_reason: 'السعر غالي ومش هقدر استلم دلوقتي',
  },
  defaultWorkflow,
  '2026-12-05T06:02:10.000Z',
  '727780',
  15,
);
assert.equal(step2LateReason.changed, true);
assert.equal(step2LateReason.updatedOrder.cancellationReason, 'السعر غالي ومش هقدر استلم دلوقتي');
assert.equal(step2LateReason.updatedOrder.confirmItSync.cancellationReason, 'السعر غالي ومش هقدر استلم دلوقتي');
assert.match(String(step2LateReason.updatedOrder.notes), /السعر غالي ومش هقدر استلم دلوقتي/);
// Once the customer reason is captured, polling stops
assert.equal(
  hasPendingConfirmItOrders([step2LateReason.updatedOrder], Date.parse('2026-12-05T06:05:00.000Z')),
  false,
);

// Extract cancellation reason from timeline event text ("سبب الإلغاء: ...")
assert.equal(
  extractConfirmItCancellationReason({
    status: 'cancelled',
    timeline: [
      { type: 'cancel_reason', message: 'سبب الإلغاء: طلبت المنتج بالغلط' },
    ],
  }),
  'طلبت المنتج بالغلط',
);

// 7) SSRF-safe dashboard list & detail enrichment merges support_requested, cancellation_reason & journey.timeline
const dashCalls: string[] = [];
const dashMap = await fetchConfirmItDashboardOrdersMap({
  ordersEndpointUrl: 'https://www.confirmit-eg.com/api/brands/testbrand/orders/',
  sessionCookie: 'sessionid=abc',
  fetchImpl: async (input: any) => {
    dashCalls.push(String(input));
    return new Response(
      JSON.stringify({
        orders: [
          { id: 352840, external_id: '4', status: 'pending', support_requested: true, cancellation_reason: '' },
          { id: 339646, external_id: '727763', status: 'cancelled', support_requested: false, cancellation_reason: 'طلبت بالغلط' },
        ],
        has_more: false,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  },
});
assert.equal(dashCalls.length, 1);
assert.equal(dashCalls[0], 'https://www.confirmit-eg.com/api/dashboard/orders/?offset=0');
assert.equal(dashMap.byId.get('352840')?.support_requested, true);
assert.equal(dashMap.byExternalId.get('727763')?.cancellation_reason, 'طلبت بالغلط');

const detailCalls: string[] = [];
const probeState = { mode: 'unknown' as const, fetchedCount: 0 };
const enriched = await enrichConfirmItRemoteOrderDetail({
  remote: { id: 401, external_id: '4', status: 'pending' },
  ordersEndpointUrl: 'https://www.confirmit-eg.com/api/brands/testbrand/orders/',
  sessionCookie: 'sessionid=abc',
  probeState,
  fetchImpl: async (input: any) => {
    detailCalls.push(String(input));
    return new Response(
      JSON.stringify({
        order: { id: 401, number: '4', status: 'pending', support_requested: true, cancellation_reason: '' },
        journey: {
          outcome: { at: '2026-12-05T05:50:21.000Z' },
          timeline: [{ at: '2026-12-05T05:50:21.000Z', title: 'Customer asked for support on WhatsApp' }],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  },
});
assert.equal(detailCalls.length, 1);
assert.equal(detailCalls[0], 'https://www.confirmit-eg.com/api/dashboard/orders/401/detail/');
assert.equal(extractConfirmItHelpRequest(enriched).helpRequested, true);

// Non-allowlisted host must never be fetched
let blockedCalled = false;
await enrichConfirmItRemoteOrderDetail({
  remote: { id: 401, status: 'pending' },
  ordersEndpointUrl: 'https://evil.example/api/brands/test/orders/',
  probeState: { mode: 'unknown', fetchedCount: 0 },
  fetchImpl: async () => {
    blockedCalled = true;
    return new Response('{}', { status: 200 });
  },
});
assert.equal(blockedCalled, false);

// 8) resolveOrderConfirmationState & buildOrder360Dossier regression tests (Order #4: sent -> help -> cancelled)
const cancelledAfterHelpOrder: any = {
  id: 'ord-4',
  orderNumber: '4',
  customerName: 'عبده سعيد',
  customerPhone: '01003296123',
  status: 'ملغي',
  totalPrice: 980,
  productPrice: 875,
  shippingFee: 100,
  cancellationReason: 'غيّرت رأيي',
  cancelledVia: 'Confirm It',
  confirmItSync: {
    status: 'sent',
    sentAt: '2026-12-05T05:50:00.000Z',
    confirmItOrderId: 352840,
    remoteStatus: 'cancelled',
    helpRequested: true,
    helpRequestedAt: '2026-12-05T05:50:30.000Z',
    cancellationReason: 'غيّرت رأيي',
    remoteUpdatedAt: '2026-12-05T06:00:00.000Z',
  },
  auditLogs: [
    { id: 'a1', action: 'إرسال إلى Confirm It', details: 'تم إرسال الطلب عبر Confirm It', timestamp: '2026-12-05T05:50:00.000Z' },
    { id: 'a2', action: 'إلغاء تلقائي عبر Confirm It', details: 'تم الإلغاء عبر Confirm It', timestamp: '2026-12-05T06:00:00.000Z' },
  ],
};
const stateCancelledHelp = resolveOrderConfirmationState(cancelledAfterHelpOrder);
assert.equal(stateCancelledHelp.status, 'cancelled');
assert.equal(stateCancelledHelp.isConfirmed, false);
assert.equal(stateCancelledHelp.isCancelled, true);
assert.equal(stateCancelledHelp.helpRequested, true);
assert.equal(stateCancelledHelp.label, '✕ ملغي عبر Confirm It');
assert.equal(stateCancelledHelp.sublabel, 'طلب مساعدة ثم ألغى — غيّرت رأيي');
assert.equal(stateCancelledHelp.automatedSendsCount, 1);

const dossierOrder4 = buildOrder360Dossier({ order: cancelledAfterHelpOrder });
assert.equal(dossierOrder4.financials.trueNetProfit, 0);
assert.equal(dossierOrder4.financials.grossCod, 0);
assert.equal(dossierOrder4.lifecycleSteps[0].alert, true);
assert.equal(dossierOrder4.lifecycleSteps[0].label.includes('ملغي'), true);
assert.equal(dossierOrder4.timeline.some((ev) => ev.id === 'tl_confirmit_help_ord-4'), true);
assert.equal(
  dossierOrder4.timeline.some((ev) => ev.id === 'tl_confirmit_res_ord-4' && String(ev.subtitle).includes('غيّرت رأيي')),
  true,
);

// Sent & waiting with "Confirm It" in auditLogs must NEVER resolve as confirmed
const sentWaitingOrder: any = {
  id: 'ord-wait',
  status: 'قيد_التنفيذ',
  confirmItSync: { status: 'sent', sentAt: '2026-12-05T05:50:00.000Z', remoteStatus: 'pending' },
  auditLogs: [{ id: 'w1', action: 'إرسال إلى Confirm It', details: 'تم إرسال رسالة Confirm It', timestamp: '2026-12-05T05:50:00.000Z' }],
};
const stateWaiting = resolveOrderConfirmationState(sentWaitingOrder);
assert.equal(stateWaiting.status, 'waiting');
assert.equal(stateWaiting.isConfirmed, false);

// Active help request while pending resolves to help_requested (not confirmed)
const activeHelpOrder: any = {
  ...sentWaitingOrder,
  status: 'في_انتظار_المكالمة',
  confirmItSync: { ...sentWaitingOrder.confirmItSync, helpRequested: true },
};
const stateHelp = resolveOrderConfirmationState(activeHelpOrder);
assert.equal(stateHelp.status, 'help_requested');
assert.equal(stateHelp.isConfirmed, false);

// Truly confirmed resolves to confirmed
const confirmedOrder: any = {
  id: 'ord-ok',
  status: 'مؤكد',
  confirmItSync: { status: 'sent', sentAt: '2026-12-05T05:50:00.000Z', remoteStatus: 'confirmed' },
};
const stateConfirmed = resolveOrderConfirmationState(confirmedOrder);
assert.equal(stateConfirmed.status, 'confirmed');
assert.equal(stateConfirmed.isConfirmed, true);
assert.equal(stateConfirmed.label, '✓ مؤكد عبر Confirm It');

console.log('Confirm It status tests passed.');

