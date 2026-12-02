import assert from 'node:assert/strict';
import {
  canAutoSyncConfirmItStatuses,
  hasPendingConfirmItOrders,
  isConfirmItTerminalOrderStatus,
  markConfirmItAutoSyncAttempt,
  normalizeConfirmItStatus,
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
assert.equal(normalizeConfirmItStatus('Cancelled'), 'cancelled');
assert.equal(normalizeConfirmItStatus('Unreachable'), 'unreachable');
assert.equal(isConfirmItTerminalOrderStatus('ملغي'), true);
assert.equal(isConfirmItTerminalOrderStatus('مؤرشف'), true);
assert.equal(isConfirmItTerminalOrderStatus('مؤكد'), false);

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

let databaseCalls = 0;
const blockedCallback = await handleConfirmIt(
  new Request('https://app.example/api/v1/confirmit/callback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ store_id: 'store-a', order_number: '727761', event: 'cancel' }),
  }),
  {},
  { prepare: () => { databaseCalls += 1; throw new Error('D1 should not be accessed'); } } as any,
);
assert.equal(blockedCallback.status, 410);
assert.equal(databaseCalls, 0);

console.log('Confirm It status tests passed.');
