import { OrderStatus } from '../types';

export interface ShippingStatusUpdate {
  carrier: string;
  externalStatus: string;
  externalCode?: string | number | null;
  internalStatus?: OrderStatus;
  reason?: string;
  eventAt: string;
  receivedAt: string;
  trackingNumber?: string;
  externalId?: string;
  metadata?: Record<string, unknown>;
  source: 'webhook' | 'polling' | 'manual';
}

const STATUS_RANK: Record<string, number> = {
  'في_انتظار_المكالمة': 10,
  'جاري_المراجعة': 20,
  'قيد_التنفيذ': 30,
  'تم_الارسال': 40,
  'قيد_الشحن': 50,
  'فشل_التوصيل': 60,
  'مؤجل': 65,
  'مرتجع': 70,
  'مرتجع_جزئي': 70,
  'تم_توصيلها': 80,
  'تم_التحصيل': 90,
  'ملغي': 100,
};

function normalize(value: unknown): string {
  return String(value || '').trim().toLowerCase();
}

export interface MapBostaStatusOptions {
  deliveryType?: unknown;
  hasPickedUp?: boolean;
}

const BOSTA_TRANSIT_OR_FINAL_CODES = [20, 21, 22, 23, 24, 30, 40, 41, 42, 45, 46, 47, 48];
const BOSTA_PRE_PICKUP_CODES = [10, 11, 100];
const TURBO_PICKED_UP_CODES = [2, 3, 4, 5, 6, 10];

export function hasRealOrderWaybill(order: any): boolean {
  if (!order || typeof order !== 'object') return false;
  const candidates = [
    order.waybillNumber,
    order.bostaTrackingNumber,
    order.bostaDeliveryId,
    order.turboTrackingNumber,
    order.turboDeliveryId,
    order.waybill,
  ];
  return candidates.some((raw) => {
    const val = String(raw || '').trim();
    if (!val) return false;
    const lower = val.toLowerCase();
    if (['-', '—', 'null', 'undefined', 'none', 'n/a', 'na', 'بدون'].includes(lower)) return false;
    if (/^https?:\/\//i.test(val)) return false;
    return true;
  });
}

export function hasBostaShipmentBeenPickedUp(order: any): boolean {
  if (!order || typeof order !== 'object') return false;
  const code = Number(order.bostaStatusCode);
  if (BOSTA_TRANSIT_OR_FINAL_CODES.includes(code)) {
    return true;
  }

  const turboCode = Number(order.turboStatus);
  if (TURBO_PICKED_UP_CODES.includes(turboCode)) {
    return true;
  }

  const timeline = Array.isArray(order.shipmentTimeline) ? order.shipmentTimeline : [];
  const hasTimelineTransit = timeline.some((ev: any) => {
    const evCode = Number(ev?.externalCode ?? ev?.code);
    if (BOSTA_TRANSIT_OR_FINAL_CODES.includes(evCode)) return true;
    const carrier = String(ev?.carrier || '').toLowerCase();
    if (carrier.includes('turbo') && TURBO_PICKED_UP_CODES.includes(evCode)) return true;
    return false;
  });
  if (hasTimelineTransit) return true;

  const bostaText = normalize(order.bostaStatus);
  if (
    bostaText.includes('picked up') ||
    bostaText.includes('received at warehouse') ||
    bostaText.includes('in transit') ||
    bostaText.includes('out for delivery') ||
    bostaText.includes('heading to') ||
    bostaText.includes('delivered') ||
    bostaText.includes('exchanged') ||
    bostaText.includes('returned') ||
    bostaText.includes('exception') ||
    bostaText.includes('تم الاستلام') ||
    bostaText.includes('تم الاستبدال') ||
    bostaText.includes('مع المندوب') ||
    bostaText.includes('جاري التوصيل')
  ) {
    return true;
  }

  const statusStr = String(order.status || '').trim();
  if (['قيد_الشحن', 'تم_توصيلها', 'تم_التوصيل', 'تم_التحصيل', 'تم_الاستبدال', 'مرتجع', 'فشل_التوصيل', 'مرتجع_جزئي', 'مرتجع_بعد_الاستلام', 'تمت_الاعادة_لشركة_الشحن', 'مدفوعة'].includes(statusStr)) {
    return true;
  }

  if (statusStr === 'تم_الارسال') {
    if (BOSTA_PRE_PICKUP_CODES.includes(code)) return false;
    const hasApiTrackedShipment = Boolean(
      String(order.bostaDeliveryId || '').trim() ||
      String(order.bostaTrackingNumber || '').trim() ||
      String(order.turboTrackingNumber || '').trim() ||
      String(order.turboDeliveryId || '').trim()
    );
    if (hasApiTrackedShipment) return false;
    return true;
  }

  return false;
}

export function unwrapBostaDeliveryType(rawType: unknown): string {
  if (rawType === undefined || rawType === null) return '';
  if (typeof rawType === 'object') {
    const obj = rawType as Record<string, unknown>;
    const val = obj.value ?? obj.name ?? obj.label ?? obj.type ?? obj.code;
    if (val !== undefined && val !== null) {
      return unwrapBostaDeliveryType(val);
    }
    return '';
  }
  const str = String(rawType).trim();
  if (!str || str === '[object Object]') return '';
  if (str === '35') return 'PICK_AND_CHOOSE';
  if (str === '30') return 'EXCHANGE';
  if (str === '25') return 'CRP';
  if (str === '15') return 'CASH_COLLECTION';
  if (str === '10') return 'SEND';
  return str;
}

export function isPickAndChooseDeliveryType(rawType: unknown): boolean {
  const s = unwrapBostaDeliveryType(rawType).toLowerCase();
  if (!s) return false;
  return (
    s === 'pick_and_choose' ||
    s === 'partial_delivery' ||
    s === '35' ||
    /pick[\s&_-]*(?:and[\s&_-]+)?choose|partial[\s_-]*delivery|توصيل[\s_-]*جزئي|توصيل[\s_-]*جزئى|تسليم[\s_-]*جزئي|تسليم[\s_-]*جزئى|استلام[\s_-]*جزئي|اختيار[\s_-]*من[\s_-]*متعدد/i.test(
      s
    )
  );
}

export function isExchangeDeliveryType(rawType: unknown): boolean {
  const s = unwrapBostaDeliveryType(rawType).toLowerCase();
  if (!s) return false;
  if (isPickAndChooseDeliveryType(s)) return true;
  return /exchange|return[\s&_-]*(?:and[\s&_-]+)?replace|replace[\s&_-]*ment|\bswap\b|استبدال|إستبدال|تبديل|طرد مقابل طرد|استرجاع مع التبديل/i.test(
    s
  );
}

export function isExchangedStatusText(rawStatus: unknown): boolean {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (!s) return false;
  return (
    s.includes('exchanged') ||
    s.includes('تم الاستبدال') ||
    s.includes('تم الإستبدال') ||
    s.includes('تم التبديل') ||
    s.includes('استبدلت')
  );
}

export function isExchangedAndReturnedStatusText(rawStatus: unknown): boolean {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (!s || !isExchangedStatusText(s)) return false;
  if (s.includes('returning')) return false;
  return (
    /\breturned\b/i.test(s) ||
    s.includes('returned to business') ||
    s.includes('returned to origin') ||
    s.includes('تم الإرجاع') ||
    s.includes('تم الارجاع') ||
    s.includes('واستلام المرتجع')
  );
}

export function isCustomerReturnPickupType(rawType: unknown): boolean {
  const s = unwrapBostaDeliveryType(rawType).toLowerCase();
  if (!s) return false;
  if (isExchangeDeliveryType(s)) return false;
  // Exclude Bosta Return-To-Origin (RTO) which is the return leg of a forward SEND / PICK_AND_CHOOSE / EXCHANGE shipment
  if (
    s === 'rto' ||
    s === 'return to origin' ||
    s === 'returned to origin' ||
    s === 'returning to origin' ||
    s === 'return to business' ||
    s === 'returned to business' ||
    s === 'returning to business'
  ) {
    return false;
  }
  return (
    s === 'customer_return_pickup' ||
    s === 'crp' ||
    s === 'return_pickup' ||
    s === 'return' ||
    s === '25' ||
    s === 'maintenance_pickup' ||
    s === 'maintenance' ||
    /customer[\s_-]*return|return[\s_-]*pickup|return[\s_-]*from[\s_-]*customer|reverse[\s_-]*pickup|\bcrp\b|maintenance[\s_-]*pickup|استرجاع|إسترجاع|إرجاع|ارجاع|سحب[\s_-]*من[\s_-]*العميل|سحب[\s_-]*شحنه|سحب[\s_-]*شحنة|صيانة|صيانه|سحب[\s_-]*للصيانة|مرتجع[\s_-]*من[\s_-]*العميل/i.test(
      s
    )
  );
}

export function isCarrierOnlinePaymentMethod(rawMethod: unknown): boolean {
  const s = String(rawMethod || '').trim().toLowerCase();
  if (!s) return false;
  if (/^(cod|cash|cash on delivery|كاش|نقدي|نقدى|تحصيل نقدي|دفع عند الاستلام)$/i.test(s)) {
    return false;
  }
  return /online|card|visa|mastercard|pos|instapay|wallet|fawry|paymob|credit[\s_-]*card|debit[\s_-]*card|prepaid|أونلاين|اونلاين|او[\s_-]*لاين|أو[\s_-]*لاين|فيزا|بطاقة|كارت|انستاباي|إنستاباي|محفظة|فوري|دفع[\s_-]*الكتروني|دفع[\s_-]*إلكتروني/i.test(
    s
  );
}

export function mapBostaStatus(
  stateValue?: unknown,
  stateCode?: number | null,
  options?: MapBostaStatusOptions
): OrderStatus | undefined {
  const typeNorm = normalize(unwrapBostaDeliveryType(options?.deliveryType));
  const isExchangeType = isExchangeDeliveryType(typeNorm);
  const isReturnPickupType = !isExchangeType && isCustomerReturnPickupType(typeNorm);

  const code = stateCode !== undefined && stateCode !== null && stateCode !== ('' as any) ? Number(stateCode) : NaN;

  if (code === 45) {
    if (isReturnPickupType) return 'مرتجع';
    if (isExchangeType || isExchangedStatusText(stateValue)) return 'تم_الاستبدال';
    return 'تم_توصيلها';
  }
  if (code === 49) {
    return options?.hasPickedUp === false ? 'ملغي' : 'مرتجع';
  }
  if ([46, 47].includes(code)) return 'مرتجع';
  if (code === 48) return 'مؤجل';
  if ([10, 11].includes(code)) return 'قيد_التنفيذ';
  if ([20, 21, 22, 23, 24, 30, 40, 41, 42].includes(code)) return 'تم_الارسال';

  const value = normalize(stateValue);
  if (isExchangedStatusText(value)) {
    return 'تم_الاستبدال';
  }
  if (value.includes('deliver') && !value.includes('attempt') && !value.includes('out for')) {
    if (isReturnPickupType) return 'مرتجع';
    if (isExchangeType) return 'تم_الاستبدال';
    return 'تم_توصيلها';
  }
  if (value.includes('cancel') || value.includes('terminate')) {
    return options?.hasPickedUp === false ? 'ملغي' : 'مرتجع';
  }
  if (value.includes('return')) return 'مرتجع';
  if (value.includes('postpone') || value.includes('action required') || value.includes('delay')) return 'مؤجل';
  if (value.includes('pickup request') || value.includes('waiting for route')) return 'قيد_التنفيذ';
  if (value.includes('transit') || value.includes('out for delivery') || value.includes('picked up') || value.includes('warehouse')) return 'تم_الارسال';
  return undefined;
}

export function mapTurboStatus(statusCode?: number | string | null, statusValue?: unknown): OrderStatus | undefined {
  const code = Number(statusCode);
  if ([1, 2].includes(code)) return 'تم_الارسال';
  if (code === 3) return 'تم_توصيلها';
  if (code === 4) return 'مرتجع_جزئي';
  if (code === 5) return 'مرتجع';
  if (code === 6) return 'قيد_الشحن';
  if (code === 10) return 'فشل_التوصيل';
  if (code === 12) return 'ملغي';

  const value = normalize(statusValue);
  if (value.includes('deliver')) return 'تم_توصيلها';
  if (value.includes('return') || value.includes('rts')) return 'مرتجع';
  if (value.includes('fail')) return 'فشل_التوصيل';
  if (value.includes('transit') || value.includes('out for')) return 'قيد_الشحن';
  if (value.includes('cancel')) return 'ملغي';
  return undefined;
}

export function getEventAt(body: any): string {
  const rawTimeStamp =
    body?.timeStamp ??
    body?.timestamp ??
    body?.data?.timeStamp ??
    body?.data?.timestamp ??
    body?.state?.timeStamp ??
    body?.state?.timestamp;
  if (rawTimeStamp !== undefined && rawTimeStamp !== null && String(rawTimeStamp).trim() !== '') {
    const asNumber = Number(rawTimeStamp);
    if (Number.isFinite(asNumber) && asNumber > 0) {
      const ms = asNumber < 1e12 ? asNumber * 1000 : asNumber;
      const tsDate = new Date(ms);
      if (!Number.isNaN(tsDate.getTime())) {
        return tsDate.toISOString();
      }
    }
  }
  const candidate =
    body?.eventAt ||
    body?.event_at ||
    body?.updatedAt ||
    body?.updated_at ||
    body?.createdAt ||
    body?.created_at ||
    rawTimeStamp;
  const date = candidate ? new Date(candidate) : new Date();
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

export function buildEventKey(update: Pick<ShippingStatusUpdate, 'carrier' | 'trackingNumber' | 'externalId' | 'externalStatus' | 'externalCode' | 'eventAt'>): string {
  return [
    update.carrier,
    update.trackingNumber || '',
    update.externalId || '',
    update.externalStatus || '',
    update.externalCode ?? '',
    update.eventAt,
  ].join('|').toLowerCase();
}

export function shouldApplyShippingUpdate(current: any, update: ShippingStatusUpdate, eventKey: string): boolean {
  if (current?.lastShippingEventKey === eventKey) return false;
  const previousAt = current?.lastShippingEventAt ? new Date(current.lastShippingEventAt).getTime() : 0;
  const incomingAt = new Date(update.eventAt).getTime();
  return !previousAt || !Number.isFinite(incomingAt) || incomingAt >= previousAt;
}

export function appendShippingTimeline(current: any, update: ShippingStatusUpdate, eventKey: string): any[] {
  const existing = Array.isArray(current?.shipmentTimeline) ? current.shipmentTimeline : [];
  if (existing.some((item: any) => item?.eventKey === eventKey)) return existing;
  return [...existing, { ...update, eventKey }].sort((a, b) => String(a.eventAt).localeCompare(String(b.eventAt))).slice(-100);
}

export function statusRank(status?: string): number {
  return STATUS_RANK[status || ''] || 0;
}

export function deriveDeliveryAttemptsCount(params: {
  explicitCount?: unknown;
  timeline?: any[];
  status?: string;
  stateCode?: number | string | null;
  stateValue?: unknown;
  previousCount?: number;
}): number {
  const prev = Math.max(0, Math.floor(Number(params.previousCount) || 0));
  const rawExplicit = params.explicitCount;
  if (rawExplicit !== undefined && rawExplicit !== null && rawExplicit !== '' && Number.isFinite(Number(rawExplicit))) {
    const num = Math.max(0, Math.floor(Number(rawExplicit)));
    return Math.max(prev, num);
  }

  let rounds = 0;
  let openRoundActive = false;

  const events = Array.isArray(params.timeline) ? params.timeline : [];
  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue;
    const isCompleted =
      typeof ev.done === 'boolean'
        ? ev.done
        : typeof ev.completed === 'boolean'
        ? ev.completed
        : Boolean(ev.date || ev.timestamp || ev.eventAt || ev.receivedAt || ev.externalStatus);
    if (!isCompleted) continue;

    const code = Number(ev.externalCode ?? ev.code ?? ev.state?.code ?? ev.statusCode);
    const label = normalize(
      ev.externalStatus ?? ev.value ?? ev.state?.value ?? (typeof ev.state === 'string' ? ev.state : '') ?? ev.status ?? ''
    );
    const isOutForDelivery =
      [40, 41].includes(code) ||
      (code === 6 && String(ev.carrier || '').toLowerCase().includes('turbo')) ||
      label.includes('out for delivery') ||
      label.includes('heading to customer') ||
      label.includes('جاري التوصيل') ||
      label.includes('خرج للتسليم') ||
      label.includes('مع المندوب');

    const isAttemptOutcome =
      [42, 45, 48].includes(code) ||
      ([3, 10].includes(code) && String(ev.carrier || '').toLowerCase().includes('turbo')) ||
      label.includes('postpon') ||
      label.includes('action required') ||
      label.includes('delay') ||
      label.includes('fail') ||
      label.includes('resched') ||
      (label.includes('deliver') && !label.includes('out for'));

    if (isOutForDelivery) {
      rounds += 1;
      openRoundActive = true;
    } else if (isAttemptOutcome) {
      if (!openRoundActive) {
        rounds += 1;
      }
      openRoundActive = false;
    }
  }

  const currentCode = Number(params.stateCode);
  const currentVal = normalize(params.stateValue);
  const currentIsAttempt =
    [40, 41, 45, 48].includes(currentCode) ||
    currentVal.includes('out for delivery') ||
    currentVal.includes('heading to customer') ||
    currentVal.includes('action required') ||
    currentVal.includes('postpon') ||
    (currentVal.includes('deliver') && !currentVal.includes('out for'));

  if (currentIsAttempt && rounds === 0) {
    rounds = 1;
  }

  const finalStatus = String(params.status || '');
  if (['تم_توصيلها', 'تم_التحصيل', 'تم_الاستبدال', 'فشل_التوصيل'].includes(finalStatus) && rounds === 0) {
    rounds = 1;
  }

  return Math.max(prev, rounds);
}
