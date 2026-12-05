import { Order, Settings } from '../types';
import { hasBostaShipmentBeenPickedUp, hasRealOrderWaybill } from './shippingStatus';
import { generateConfirmItSecretHex, timingSafeSecretEqual } from './confirmit';

export type AkkedConfirmedStatus = 'قيد_التنفيذ' | 'مؤكد' | 'keep';
export type AkkedCancelledStatus = 'ملغي' | 'في_انتظار_المكالمة' | 'مؤجل' | 'keep';

export interface ResolvedAkkedConfig {
  isActive: boolean;
  apiKey: string;
  senderId: string;
  webhookUrl: string;
  language: 'ar' | 'en';
  defaultTemplateKey:
    | 'order_confirmation'
    | 'confirmed_reply'
    | 'cancelled_reply'
    | 'paid_order'
    | 'abandoned_cart';
  autoSendOnNewOrder: boolean;
  sendOnlinePaidOrders: boolean;
  confirmedStatus: AkkedConfirmedStatus;
  cancelledStatus: AkkedCancelledStatus;
  autoCreateBostaOnConfirm: boolean;
  callbackSecret: string;
}

export function formatAkkedE164Phone(rawPhone?: string | null): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return '+' + digits.slice(2);
  if (digits.startsWith('20') && digits.length >= 12) return '+' + digits;
  if (digits.startsWith('01') && digits.length === 11) return '+2' + digits;
  if (digits.startsWith('1') && digits.length === 10) return '+20' + digits;
  if (digits.startsWith('05') && digits.length === 10) return '+966' + digits.slice(1);
  if (digits.startsWith('966') || digits.startsWith('971') || digits.startsWith('965')) {
    return '+' + digits;
  }
  return digits.startsWith('+') ? digits : '+' + digits;
}

export function normalizeAkkedRemoteStatus(value: unknown): string {
  const status = String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/[ـ]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!status) return '';
  if (
    /\b(?:not\s+(?:yet\s+)?confirmed|unconfirmed|pending|awaiting|queued|sent)\b/.test(status) ||
    /بانتظار|قيد الانتظار|في الانتظار|مستني|معلق|غير مؤكد/.test(status)
  ) {
    return 'pending';
  }
  if (/cancel|declin|reject|ملغ|الغاء|الغ|اتلغ|لغي|لغى|مرفوض|رفض/.test(status)) {
    return 'cancelled';
  }
  if (/address|عنوان/.test(status)) {
    return 'address_updated';
  }
  if (/confirm|مؤكد|تاكيد|اكد|اتاكد|موافق/.test(status)) {
    return 'confirmed';
  }
  return status;
}

export function isAkkedUrl(url?: string | null): boolean {
  if (!url) return false;
  return String(url).toLowerCase().includes('akked.app');
}

export function isAkkedWebhookUrl(url?: string | null): boolean {
  if (!url) return false;
  const lower = String(url).toLowerCase();
  return lower.includes('akked.app/api/webhooks') || lower.includes('akked.app/webhooks');
}

export function normalizeAkkedUrl(url: string): string {
  if (!isAkkedUrl(url)) return url;
  if (isAkkedWebhookUrl(url)) return url;
  if (url.includes('/docs') || url.endsWith('akked.app') || url.endsWith('akked.app/')) {
    return 'https://akked.app/api/v1/messages';
  }
  return url;
}

export function isAkkedEnabled(settings?: Partial<Settings> | null): boolean {
  if (!settings) return false;
  const akkedInt = settings.akkedIntegration;
  const platAkked = (settings as any).platformConfigs?.akked;
  if (platAkked?.isActive === false || akkedInt?.isActive === false) {
    // Only consider active webhooks if the integration itself is not explicitly disabled
    if (akkedInt?.isActive === false && platAkked?.isActive === false) return false;
  }

  const hasIntActive =
    akkedInt?.isActive === true &&
    Boolean(String(akkedInt?.apiKey || platAkked?.apiKey || '').trim());
  if (hasIntActive) return true;

  const connectedPlatforms = settings.connectedPlatforms || [];
  if (
    connectedPlatforms.includes('akked') &&
    platAkked?.isActive !== false &&
    Boolean(String(platAkked?.apiKey || akkedInt?.apiKey || '').trim())
  ) {
    return true;
  }

  const hasActiveWebhook = (settings.storeWebhooks || []).some(
    (wh: any) => wh?.isActive !== false && isAkkedUrl(wh?.url)
  );
  if (hasActiveWebhook && akkedInt?.isActive !== false && platAkked?.isActive !== false) {
    return true;
  }

  return false;
}

export function resolveAkkedConfigFromSettings(
  settings?: Partial<Settings> | null
): ResolvedAkkedConfig {
  const akkedInt = settings?.akkedIntegration || ({} as any);
  const platAkked = (settings as any)?.platformConfigs?.akked || {};
  const akkedWebhook = (settings?.storeWebhooks || []).find(
    (wh: any) => wh?.isActive !== false && isAkkedUrl(wh?.url)
  );

  const apiKey = String(
    akkedInt.apiKey || platAkked.apiKey || akkedWebhook?.secretKey || ''
  )
    .trim()
    .replace(/^Bearer\s+/i, '');

  const webhookUrl = akkedWebhook?.url ? normalizeAkkedUrl(String(akkedWebhook.url)) : '';

  const confirmedRaw = akkedInt.confirmedStatus;
  const confirmedStatus: AkkedConfirmedStatus =
    confirmedRaw === 'مؤكد' || confirmedRaw === 'keep' || confirmedRaw === 'قيد_التنفيذ'
      ? confirmedRaw
      : 'قيد_التنفيذ';

  const cancelledRaw = akkedInt.cancelledStatus;
  const cancelledStatus: AkkedCancelledStatus =
    cancelledRaw === 'ملغي' ||
    cancelledRaw === 'في_انتظار_المكالمة' ||
    cancelledRaw === 'مؤجل' ||
    cancelledRaw === 'keep'
      ? cancelledRaw
      : 'ملغي';

  return {
    isActive: isAkkedEnabled(settings),
    apiKey,
    senderId: String(akkedInt.senderId || platAkked.shopId || '').trim(),
    webhookUrl,
    language: akkedInt.language === 'en' ? 'en' : 'ar',
    defaultTemplateKey: akkedInt.defaultTemplateKey || 'order_confirmation',
    autoSendOnNewOrder: akkedInt.autoSendOnNewOrder !== false,
    sendOnlinePaidOrders: Boolean(akkedInt.sendOnlinePaidOrders),
    confirmedStatus,
    cancelledStatus,
    autoCreateBostaOnConfirm: akkedInt.autoCreateBostaOnConfirm !== false,
    callbackSecret: String(akkedInt.callbackSecret || '').trim(),
  };
}

export function isOrderPaidOnlineForAkked(order: any): boolean {
  const payStatus = String(order?.paymentStatus || '').trim();
  const payMethod = String(order?.paymentMethod || '').trim().toLowerCase();
  const isOnlineMethod = Boolean(
    payMethod &&
      !payMethod.includes('cod') &&
      !payMethod.includes('cash') &&
      !payMethod.includes('عند الاستلام') &&
      !payMethod.includes('نقدي')
  );
  return payStatus === 'مدفوع' || (isOnlineMethod && payStatus !== 'بانتظار الدفع');
}

export function buildAkkedPayload(
  event: string,
  rawData: any,
  options?: { storeName?: string; language?: string; templateKey?: string }
) {
  const language = options?.language === 'en' ? 'en' : 'ar';
  const storeName = options?.storeName || 'متجرنا الإلكتروني';

  const data = rawData?.data || rawData || {};
  const customerName =
    data.customer_name || data.customerName || data.customer?.name || 'العميل العزيز';
  const rawPhone =
    data.customer_phone ||
    data.customerPhone ||
    data.customer?.phone ||
    data.phone ||
    '';
  const to = formatAkkedE164Phone(rawPhone);

  const orderNumber = String(
    data.order_number ||
      data.orderNumber ||
      data.id ||
      Math.floor(1000 + Math.random() * 9000)
  );
  const totalPrice =
    data.total_price !== undefined
      ? data.total_price
      : data.totalPrice !== undefined
      ? data.totalPrice
      : data.total ?? 0;
  const currency = 'EGP';
  const total = `${totalPrice} ${currency}`;

  let itemsStr = 'منتجات المتجر';
  if (Array.isArray(data.items) && data.items.length > 0) {
    itemsStr = data.items
      .map((it: any) => {
        const q = it.quantity || 1;
        const n = it.name || it.product_name || it.productName || 'منتج';
        const p = it.price ? ` (${it.price} ${currency})` : '';
        return `${q} x ${n}${p}`;
      })
      .join('، ');
  } else if (typeof data.items === 'string' && data.items.trim()) {
    itemsStr = data.items;
  } else if (data.product_name || data.productName || data.name) {
    itemsStr = `1 x ${data.product_name || data.productName || data.name}`;
  }
  if (itemsStr.length > 1900) itemsStr = itemsStr.substring(0, 1900) + '...';

  const addrParts = [
    data.governorate,
    data.city,
    data.shipping_area || data.shippingArea,
    data.customer_address || data.customerAddress || data.address,
  ].filter(Boolean);
  let address =
    addrParts.length > 0
      ? addrParts.join('، ')
      : 'القاهرة، جمهورية مصر العربية';
  if (address.length > 500) address = address.substring(0, 500);

  let orderDate = '';
  try {
    const d =
      data.created_at || data.createdAt || data.date
        ? new Date(data.created_at || data.createdAt || data.date)
        : new Date();
    orderDate = d.toLocaleDateString('ar-EG', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    orderDate = new Date().toISOString().split('T')[0];
  }

  let templateKey = options?.templateKey;
  if (!templateKey) {
    if (event === 'cart.abandoned') {
      templateKey = 'abandoned_cart';
    } else if (event === 'order.cancelled' || data.status === 'ملغي') {
      templateKey = 'cancelled_reply';
    } else if (
      event === 'order.confirmed' ||
      data.status === 'تم_التأكيد' ||
      data.status === 'تم_توصيلها'
    ) {
      templateKey = 'confirmed_reply';
    } else if (isOrderPaidOnlineForAkked(data)) {
      templateKey = 'paid_order';
    } else {
      templateKey = 'order_confirmation';
    }
  }

  let parameters: Record<string, string> = {};
  if (templateKey === 'order_confirmation' || templateKey === 'paid_order') {
    parameters = {
      customer_name: String(customerName).substring(0, 120),
      order_number: String(orderNumber).substring(0, 80),
      store_name: String(storeName).substring(0, 120),
      total: String(total).substring(0, 40),
      currency: currency.substring(0, 3),
      items: String(itemsStr).substring(0, 2000),
      address: String(address).substring(0, 512),
      order_date: String(orderDate).substring(0, 64),
    };
  } else if (
    templateKey === 'confirmed_reply' ||
    templateKey === 'cancelled_reply'
  ) {
    parameters = {
      customer_name: String(customerName).substring(0, 120),
      order_number: String(orderNumber).substring(0, 80),
    };
  } else if (templateKey === 'abandoned_cart') {
    parameters = {
      customer_name: String(customerName).substring(0, 120),
      store_name: String(storeName).substring(0, 120),
      total: String(total).substring(0, 40),
      currency: currency.substring(0, 3),
      cart_step: 'checkout',
      recovery_url: String(
        data.recovery_url || data.recoveryUrl || 'https://akked.app'
      ).substring(0, 2048),
    };
  } else {
    templateKey = 'order_confirmation';
    parameters = {
      customer_name: String(customerName).substring(0, 120),
      order_number: String(orderNumber).substring(0, 80),
      store_name: String(storeName).substring(0, 120),
      total: String(total).substring(0, 40),
      currency: currency.substring(0, 3),
      items: String(itemsStr).substring(0, 2000),
      address: String(address).substring(0, 512),
      order_date: String(orderDate).substring(0, 64),
    };
  }

  return {
    to,
    template_key: templateKey,
    language,
    parameters,
  };
}

export interface AkkedInboundApplicationResult {
  changed: boolean;
  appliedAction: string;
  updatedOrder: any;
  shouldAutoCreateBosta: boolean;
  shouldAutoCancelCarrier: boolean;
  rejectedAlreadyPickedUp: boolean;
}

export function applyAkkedInboundState(
  currentOrder: any,
  body: any,
  workflow: Pick<
    ResolvedAkkedConfig,
    'confirmedStatus' | 'cancelledStatus' | 'autoCreateBostaOnConfirm'
  >,
  nowIso: string,
  suffix: string | number = 0
): AkkedInboundApplicationResult {
  const rawEvent = String(body?.event || body?.type || body?.action || '').toLowerCase();
  const rawStatus = String(
    body?.status || body?.order_status || body?.data?.status || ''
  ).toLowerCase();
  const newAddress = String(
    body?.new_address ||
      body?.address ||
      body?.customer_address ||
      body?.data?.address ||
      body?.data?.new_address ||
      ''
  ).trim();
  const newGovernorate = String(
    body?.new_governorate ||
      body?.governorate ||
      body?.city ||
      body?.data?.governorate ||
      ''
  ).trim();
  const cancelReason = String(
    body?.reason ||
      body?.cancel_reason ||
      body?.cancellation_reason ||
      body?.data?.reason ||
      ''
  ).trim();
  const customerNotes = String(
    body?.customer_notes || body?.comment || body?.notes || ''
  ).trim();

  const normalizedCombined = normalizeAkkedRemoteStatus(
    `${rawEvent} ${rawStatus}`
  );
  const isConfirm =
    normalizedCombined === 'confirmed' ||
    rawEvent.includes('confirm') ||
    rawStatus.includes('confirm') ||
    rawStatus.includes('مؤكد') ||
    body?.action === 'confirm' ||
    body?.confirmed === true;

  const isCancel =
    !isConfirm &&
    (normalizedCombined === 'cancelled' ||
      rawEvent.includes('cancel') ||
      rawStatus.includes('cancel') ||
      rawStatus.includes('ملغي') ||
      body?.action === 'cancel' ||
      body?.cancelled === true);

  const isAddressUpdate =
    Boolean(newAddress) ||
    rawEvent.includes('address') ||
    rawStatus.includes('address') ||
    body?.action === 'edit_address' ||
    body?.action === 'address_updated';

  const updatedOrder = { ...currentOrder };
  const prevSync = currentOrder.akkedSync || {};
  const auditLogs = Array.isArray(currentOrder.auditLogs)
    ? [...currentOrder.auditLogs]
    : [];
  const confirmationLogs = Array.isArray(currentOrder.confirmationLogs)
    ? [...currentOrder.confirmationLogs]
    : [];

  let changed = false;
  let appliedAction = 'updated';
  let shouldAutoCreateBosta = false;
  let shouldAutoCancelCarrier = false;
  let rejectedAlreadyPickedUp = false;

  const currentStatus = String(currentOrder.status || '').trim();
  const hasCarrierWaybill = hasRealOrderWaybill(currentOrder);
  const isDispatchedStatus = ['تم_الارسال', 'قيد_التوصيل', 'تم_التوصيل', 'تم_التحصيل', 'مرتجع', 'فشل_التوصيل'].includes(
    currentStatus
  );
  const alreadyPickedUp =
    hasBostaShipmentBeenPickedUp(currentOrder) ||
    (hasCarrierWaybill &&
      isDispatchedStatus &&
      currentOrder.bostaStatusCode === undefined &&
      !String(currentOrder.bostaStatus || '').trim());

  const appendNote = (line: string) => {
    const existingNotes = String(updatedOrder.notes || '');
    if (!existingNotes.includes(line)) {
      updatedOrder.notes = existingNotes ? `${existingNotes}\n${line}` : line;
    }
    const existingInternal = String(updatedOrder.internalNotes || '');
    if (!existingInternal.includes(line)) {
      updatedOrder.internalNotes = existingInternal
        ? `${existingInternal}\n${line}`
        : line;
    }
  };

  if (isConfirm) {
    const targetStatus =
      workflow.confirmedStatus === 'keep' ? currentStatus : workflow.confirmedStatus;

    if (
      targetStatus &&
      targetStatus !== currentStatus &&
      !isDispatchedStatus &&
      currentStatus !== 'ملغي' &&
      currentStatus !== 'مؤرشف'
    ) {
      updatedOrder.status = targetStatus;
      changed = true;
    }

    if (!updatedOrder.confirmedAt) {
      updatedOrder.confirmedAt = nowIso;
      changed = true;
    }
    if (updatedOrder.confirmedVia !== 'Akked WhatsApp') {
      updatedOrder.confirmedVia = 'Akked WhatsApp';
      changed = true;
    }

    updatedOrder.akkedSync = {
      ...prevSync,
      status: prevSync.status || 'sent',
      sentAt: prevSync.sentAt || nowIso,
      orderNumberSent:
        prevSync.orderNumberSent ||
        String(currentOrder.orderNumber || currentOrder.id || ''),
      remoteStatus: 'confirmed',
      remoteUpdatedAt: nowIso,
    };

    const noteMsg = `تم تأكيد الطلب آلياً بواسطة العميل عبر واتساب (منصة أكد)`;
    appendNote(noteMsg);
    auditLogs.push({
      id: `akked_conf_${Date.now()}_${suffix}`,
      timestamp: nowIso,
      action: 'تأكيد العميل عبر أكد (Akked)',
      details: `أكد العميل الطلب عبر منصة أكد${
        updatedOrder.status !== currentStatus
          ? ` وتم تحديث الحالة إلى «${updatedOrder.status}»`
          : ''
      }`,
      userEmail: 'Akked Bot',
    });
    confirmationLogs.push({
      id: `akked_clog_${Date.now()}_${suffix}`,
      action: 'confirmed',
      provider: 'Akked',
      previousStatus: currentStatus,
      newStatus: updatedOrder.status,
      timestamp: nowIso,
    });
    appliedAction = 'order.confirmed';

    const isBostaOrder =
      currentOrder.shippingCompany === 'بوسطة' ||
      String(currentOrder.shippingCompany || '').toLowerCase().includes('bosta');
    if (
      workflow.autoCreateBostaOnConfirm &&
      isBostaOrder &&
      !hasCarrierWaybill &&
      updatedOrder.status !== 'ملغي' &&
      updatedOrder.status !== 'مؤرشف'
    ) {
      shouldAutoCreateBosta = true;
    }
    changed = true;
  } else if (isCancel) {
    const reasonText = cancelReason || 'طلب العميل الإلغاء عبر الواتساب (أكد)';

    if (alreadyPickedUp) {
      rejectedAlreadyPickedUp = true;
      appliedAction = 'order.cancel_rejected_picked_up';
      updatedOrder.akkedSync = {
        ...prevSync,
        status: prevSync.status || 'sent',
        sentAt: prevSync.sentAt || nowIso,
        orderNumberSent:
          prevSync.orderNumberSent ||
          String(currentOrder.orderNumber || currentOrder.id || ''),
        remoteStatus: 'cancelled',
        remoteUpdatedAt: nowIso,
      };
      const holdNote = `[أكد] طلب العميل الإلغاء عبر واتساب بعد استلام المندوب للشحنة؛ تبقى الشحنة كما هي (${currentStatus}).`;
      appendNote(holdNote);
      auditLogs.push({
        id: `akked_hold_${Date.now()}_${suffix}`,
        timestamp: nowIso,
        action: 'طلب إلغاء بعد استلام المندوب (أكد)',
        details: holdNote,
        userEmail: 'Akked Bot',
      });
      changed = true;
    } else {
      const targetCancelStatus =
        workflow.cancelledStatus === 'keep' ? currentStatus : workflow.cancelledStatus;
      if (targetCancelStatus && targetCancelStatus !== currentStatus) {
        updatedOrder.status = targetCancelStatus;
      }
      updatedOrder.cancelledAt = updatedOrder.cancelledAt || nowIso;
      updatedOrder.cancelledVia = 'Akked WhatsApp';
      updatedOrder.cancelReason = reasonText;
      updatedOrder.cancellationReason =
        updatedOrder.cancellationReason || reasonText;
      updatedOrder.akkedSync = {
        ...prevSync,
        status: prevSync.status || 'sent',
        sentAt: prevSync.sentAt || nowIso,
        orderNumberSent:
          prevSync.orderNumberSent ||
          String(currentOrder.orderNumber || currentOrder.id || ''),
        remoteStatus: 'cancelled',
        remoteUpdatedAt: nowIso,
      };
      const noteMsg = `تم إلغاء الطلب من قِبل العميل عبر واتساب (منصة أكد): ${reasonText}`;
      appendNote(noteMsg);
      auditLogs.push({
        id: `akked_canc_${Date.now()}_${suffix}`,
        timestamp: nowIso,
        action: 'إلغاء العميل عبر أكد (Akked)',
        details: `${noteMsg} -> الحالة: ${updatedOrder.status}`,
        userEmail: 'Akked Bot',
      });
      confirmationLogs.push({
        id: `akked_clog_${Date.now()}_${suffix}`,
        action: 'cancelled',
        provider: 'Akked',
        previousStatus: currentStatus,
        newStatus: updatedOrder.status,
        reason: reasonText,
        timestamp: nowIso,
      });
      shouldAutoCancelCarrier = updatedOrder.status === 'ملغي';
      appliedAction = 'order.cancelled';
      changed = true;
    }
  }

  if (isAddressUpdate && newAddress) {
    updatedOrder.customerAddress = newAddress;
    updatedOrder.address = newAddress;
    if (newGovernorate) {
      updatedOrder.governorate = newGovernorate;
      updatedOrder.city = newGovernorate;
    }
    if (!isConfirm && !isCancel) {
      updatedOrder.akkedSync = {
        ...prevSync,
        status: prevSync.status || 'sent',
        sentAt: prevSync.sentAt || nowIso,
        remoteStatus: 'address_updated',
        remoteUpdatedAt: nowIso,
      };
    }
    const noteMsg = `تم تعديل عنوان التوصيل عبر واتساب (منصة أكد) إلى: "${newAddress}"${
      newGovernorate ? ` (${newGovernorate})` : ''
    }`;
    appendNote(noteMsg);
    auditLogs.push({
      id: `akked_addr_${Date.now()}_${suffix}`,
      timestamp: nowIso,
      action: 'تحديث العنوان عبر أكد (Akked)',
      details: noteMsg,
      userEmail: 'Akked Bot',
    });
    appliedAction = isConfirm
      ? 'order.confirmed_with_address_change'
      : 'order.address_updated';
    changed = true;
  }

  if (customerNotes && !isConfirm && !isCancel && !isAddressUpdate) {
    appendNote(`ملاحظة العميل من واتساب (أكد): ${customerNotes}`);
    changed = true;
  }

  if (changed) {
    updatedOrder.auditLogs = auditLogs;
    updatedOrder.confirmationLogs = confirmationLogs;
    updatedOrder.updatedAt = nowIso;
  }

  return {
    changed,
    appliedAction,
    updatedOrder,
    shouldAutoCreateBosta,
    shouldAutoCancelCarrier,
    rejectedAlreadyPickedUp,
  };
}

export function generateAkkedCallbackSecretHex(byteLength = 24): string {
  return generateConfirmItSecretHex(byteLength);
}

export function verifyAkkedWebhookSecret(
  providedSecret: string,
  expectedSecret: string,
  storeApiKeys: Array<{ key?: string }> = []
): boolean {
  if (!expectedSecret) {
    // Allow store API key if callbackSecret is not set yet, or backwards-compatible store lookup
    if (providedSecret && storeApiKeys.some((k) => timingSafeSecretEqual(k?.key, providedSecret))) {
      return true;
    }
    return true;
  }
  if (!providedSecret) return false;
  if (timingSafeSecretEqual(providedSecret, expectedSecret)) return true;
  return storeApiKeys.some((k) => timingSafeSecretEqual(k?.key, providedSecret));
}

export function redactAkkedForStorefrontSettings<
  T extends Record<string, any> | null | undefined,
>(settings: T): T {
  if (!settings || typeof settings !== 'object') return settings;
  const clone: Record<string, any> = { ...settings };
  if (clone.akkedIntegration && typeof clone.akkedIntegration === 'object') {
    clone.akkedIntegration = {
      isActive: Boolean(clone.akkedIntegration.isActive),
    };
  }
  if (
    clone.platformConfigs &&
    typeof clone.platformConfigs === 'object' &&
    clone.platformConfigs.akked
  ) {
    clone.platformConfigs = {
      ...clone.platformConfigs,
      akked: {
        appId: 'akked',
        isActive: Boolean(clone.platformConfigs.akked.isActive),
      },
    };
  }
  return clone as T;
}

export function mergePreservedAkkedSecrets(
  incomingSettings: any,
  existingSettings: any
): any {
  if (!incomingSettings || typeof incomingSettings !== 'object') return incomingSettings;
  const incomingAkked = incomingSettings.akkedIntegration;
  const existingAkked = existingSettings?.akkedIntegration;
  if (!incomingAkked && !existingAkked) return incomingSettings;

  const nextAkked: Record<string, any> = { ...(incomingAkked || {}) };
  if (!nextAkked.apiKey && existingAkked?.apiKey) {
    nextAkked.apiKey = existingAkked.apiKey;
  }
  if (!nextAkked.callbackSecret && existingAkked?.callbackSecret) {
    nextAkked.callbackSecret = existingAkked.callbackSecret;
  }

  return {
    ...incomingSettings,
    akkedIntegration: nextAkked,
  };
}
