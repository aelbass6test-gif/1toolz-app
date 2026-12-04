import assert from 'node:assert/strict';
import {
  applyConfirmItRemoteState,
  canAutoSyncConfirmItStatuses,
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
  timingSafeSecretEqual,
  withConfirmItAutoSyncLock,
} from '../utils/confirmit';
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

console.log('Confirm It status tests passed.');
