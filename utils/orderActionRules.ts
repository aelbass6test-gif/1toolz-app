import type { Order } from '../types';
import { isSheetReconciledOrder } from './financials';
import { normalizeConfirmItStatus } from './confirmit';

export const FINAL_TERMINAL_ORDER_STATUSES = new Set<string>([
  'تم_توصيلها',
  'تم_التوصيل',
  'تم_التحصيل',
  'مرتجع',
  'مرتجع_جزئي',
  'فشل_التوصيل',
  'ملغي',
  'مؤرشف',
  'مرتجع_بعد_الاستلام',
  'تم_الاستبدال',
  'تمت_الاعادة_لشركة_الشحن',
  'مدفوعة',
]);

export const DISPATCHED_OR_FINAL_STATUSES = new Set<string>([
  ...FINAL_TERMINAL_ORDER_STATUSES,
  'تم_الارسال',
  'قيد_الشحن',
]);

export const PRE_DISPATCH_CONFIRMATION_STATUSES = new Set<string>([
  'في_انتظار_المكالمة',
  'جاري_المراجعة',
  'مؤجل',
  'مجدول',
  'pending',
  'بانتظار_المكالمة',
]);

const EXCHANGE_BLOCKED_STATUSES = new Set<string>([
  'ملغي',
  'مؤرشف',
  'مرتجع',
  'مرتجع_جزئي',
  'فشل_التوصيل',
  'مرتجع_بعد_الاستلام',
  'تمت_الاعادة_لشركة_الشحن',
]);

export const isSheetImportedOrder = (order: Order | null | undefined): boolean =>
  Boolean(order && order.platform === 'bosta_sheet_import');

export const isSheetLockedOrder = (order: Order | null | undefined): boolean =>
  Boolean(isSheetReconciledOrder(order));

export const isOrderArchived = (order: Order | null | undefined): boolean =>
  Boolean(order && (order.isArchived === true || order.status === 'مؤرشف'));

export const archiveOrderPreservingStatus = (
  order: Order,
  reason: 'archived' | 'deleted' = 'archived',
  nowIso: string = new Date().toISOString()
): Order => {
  const preservedStatus =
    order.status === 'مؤرشف'
      ? order.previousStatusBeforeArchive || 'جاري_المراجعة'
      : order.status;
  return {
    ...order,
    status: preservedStatus,
    isArchived: true,
    archivedAt: nowIso,
    archiveReason: reason,
    previousStatusBeforeArchive: preservedStatus,
    updatedAt: nowIso,
  };
};

export const unarchiveOrderRestoringStatus = (
  order: Order,
  nowIso: string = new Date().toISOString()
): Order => {
  const restoredStatus =
    order.status === 'مؤرشف'
      ? order.previousStatusBeforeArchive || 'جاري_المراجعة'
      : order.status;
  return {
    ...order,
    status: restoredStatus,
    isArchived: false,
    archivedAt: undefined,
    archiveReason: undefined,
    updatedAt: nowIso,
  };
};

export const isOrderTerminalStatus = (order: Order | null | undefined): boolean => {
  if (!order) return false;
  return FINAL_TERMINAL_ORDER_STATUSES.has(String(order.status || '').trim());
};

export const hasActiveCarrierWaybill = (order: Order | null | undefined): boolean => {
  if (!order) return false;
  return Boolean(
    order.turboTrackingNumber ||
      order.bostaDeliveryId ||
      order.bostaTrackingNumber ||
      (order.waybillNumber && !String(order.waybillNumber).trim().startsWith('http'))
  );
};

export const hasRecordedConfirmationTrail = (order: Order | null | undefined): boolean => {
  if (!order) return false;
  const orderAny = order as any;
  const sync = order.confirmItSync;
  const hasSyncTrail = Boolean(
    sync &&
      (sync.status ||
        sync.remoteStatus ||
        sync.helpRequested ||
        sync.sentAt ||
        sync.remoteUpdatedAt)
  );
  const akkedSync = (order as any).akkedSync;
  const hasAkkedTrail = Boolean(
    akkedSync &&
      (akkedSync.status ||
        akkedSync.remoteStatus ||
        akkedSync.sentAt ||
        akkedSync.remoteUpdatedAt)
  );
  const hasViaTrail = Boolean(
    String(orderAny.confirmedVia || '').trim() ||
      String(orderAny.cancelledVia || '').trim()
  );
  const whatsappLogs = Array.isArray(orderAny.whatsappLogs)
    ? orderAny.whatsappLogs
    : Array.isArray(orderAny.whatsapp_logs)
    ? orderAny.whatsapp_logs
    : [];
  return hasSyncTrail || hasAkkedTrail || hasViaTrail || whatsappLogs.length > 0;
};

export const shouldShowConfirmationBadge = (order: Order | null | undefined): boolean => {
  if (!order) return false;
  if (isSheetLockedOrder(order)) return false;
  const status = String(order.status || '').trim();
  // Always display current confirmation state for pre-dispatch cancelled orders
  // (e.g., cancelled via Confirm It vs cancelled manually before confirmation)
  if (status === 'ملغي' && !hasActiveCarrierWaybill(order)) return true;
  // Preserve read-only confirmation audit badge for any non-sheet order with real confirmation history
  if (hasRecordedConfirmationTrail(order)) return true;
  if (DISPATCHED_OR_FINAL_STATUSES.has(status)) return false;
  if (status === 'قيد_التنفيذ' && hasActiveCarrierWaybill(order)) return false;
  return true;
};

export const canSendOrderConfirmation = (order: Order | null | undefined): boolean => {
  if (!shouldShowConfirmationBadge(order) || !order) return false;
  if (hasActiveCarrierWaybill(order)) return false;

  const status = String(order.status || '').trim();
  if (DISPATCHED_OR_FINAL_STATUSES.has(status)) return false;
  if (status === 'مؤكد') return false;

  const remoteStatus = normalizeConfirmItStatus(order.confirmItSync?.remoteStatus);
  const akkedRemoteStatus = normalizeConfirmItStatus((order as any).akkedSync?.remoteStatus);
  if (
    remoteStatus === 'confirmed' ||
    remoteStatus === 'cancelled' ||
    akkedRemoteStatus === 'confirmed' ||
    akkedRemoteStatus === 'cancelled'
  ) return false;

  if (status === 'قيد_التنفيذ') {
    const confirmedVia = String((order as any).confirmedVia || (order as any).confirmed_via || '').trim();
    const confirmedAt = String((order as any).confirmedAt || (order as any).confirmed_at || '').trim();
    const logs = Array.isArray((order as any).confirmationLogs)
      ? (order as any).confirmationLogs
      : Array.isArray((order as any).confirmation_logs)
      ? (order as any).confirmation_logs
      : [];
    const hasConfirmedLog = logs.some((log: any) => String(log?.action || '').toLowerCase() === 'confirmed');
    if (confirmedVia || confirmedAt || hasConfirmedLog) return false;
  }

  return true;
};

export const isCarrierWaybillStatusLocked = (
  order: Order | null | undefined
): boolean => {
  if (!order) return false;
  if (isSheetLockedOrder(order)) return false;
  return hasActiveCarrierWaybill(order);
};

export const canManagerUnlockCarrierStatus = (
  currentUser:
    | {
        id?: string;
        isAdmin?: boolean;
        ownedStoreIds?: string[];
        stores?: Array<{ id?: string }>;
        isEmployeeSession?: boolean;
        role?: string;
      }
    | null
    | undefined,
  activeStore?: { id?: string } | null
): boolean => {
  if (!currentUser) return true;
  if ((currentUser as any).isEmployeeSession) return false;
  if (currentUser.isAdmin) return true;
  const roleStr = String((currentUser as any).role || '').trim().toLowerCase();
  if (roleStr === 'admin' || roleStr === 'owner' || roleStr === 'manager') return true;
  if (activeStore?.id) {
    if (Array.isArray(currentUser.ownedStoreIds) && currentUser.ownedStoreIds.includes(activeStore.id)) {
      return true;
    }
    if (Array.isArray(currentUser.stores) && currentUser.stores.some((s) => s?.id === activeStore.id)) {
      return true;
    }
  }
  return false;
};

export interface OrderCarrierActions {
  hasShipment: boolean;
  isSheetLocked: boolean;
  isSheetImported: boolean;
  isTerminal: boolean;
  canDispatchToCarrier: boolean;
  canSyncWithCarrier: boolean;
  canCancelCarrierShipment: boolean;
  canPrintShippingWaybill: boolean;
  canEditCarrierShipment: boolean;
  canTrackCarrierShipment: boolean;
  canSendCarrierTrackingNotification: boolean;
  canStartExchangeOrReturn: boolean;
}

export const getOrderCarrierActions = (order: Order | null | undefined): OrderCarrierActions => {
  const hasShipment = hasActiveCarrierWaybill(order);
  const isSheetLocked = isSheetLockedOrder(order);
  const isSheetImported = isSheetImportedOrder(order);
  const isTerminal = isOrderTerminalStatus(order);
  const status = String(order?.status || '').trim();
  const isRemoteCancelled =
    normalizeConfirmItStatus(order?.confirmItSync?.remoteStatus) === 'cancelled' ||
    normalizeConfirmItStatus((order as any)?.akkedSync?.remoteStatus) === 'cancelled';

  return {
    hasShipment,
    isSheetLocked,
    isSheetImported,
    isTerminal,
    canDispatchToCarrier: !hasShipment && !isSheetLocked && !isTerminal && !isRemoteCancelled,
    canSyncWithCarrier: hasShipment && !isSheetLocked && !isTerminal,
    canCancelCarrierShipment: hasShipment && !isSheetLocked && !isTerminal,
    canPrintShippingWaybill: !isSheetLocked && !isTerminal,
    canEditCarrierShipment: hasShipment && !isSheetLocked && !isTerminal,
    canTrackCarrierShipment: hasShipment,
    canSendCarrierTrackingNotification: hasShipment && !isSheetLocked && !isTerminal,
    canStartExchangeOrReturn: !isSheetImported && !EXCHANGE_BLOCKED_STATUSES.has(status),
  };
};

