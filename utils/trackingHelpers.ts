import { Order, OrderStatus } from '../types';
import {
  deriveDeliveryAttemptsCount,
  isExchangedAndReturnedStatusText,
  isExchangedStatusText,
  mapBostaStatus,
  mapTurboStatus,
  unwrapBostaDeliveryType,
} from './shippingStatus';
import { isPosOrDirectOrder } from './financials';

export type TrackingTone = 'neutral' | 'info' | 'warning' | 'success' | 'danger';

export interface TranslatedCarrierStatus {
  arabic: string;
  raw: string;
  tone: TrackingTone;
  stage: 1 | 2 | 3 | 4;
}

export interface NormalizedTimelineEvent {
  id: string;
  rawLabel: string;
  arabicLabel: string;
  code?: string | number | null;
  timestamp?: string;
  formattedDate?: string;
  done: boolean;
  tone: TrackingTone;
  reason?: string;
  location?: string;
  source: 'carrier' | 'local';
}

export interface NormalizedTrackingSummary {
  status: TranslatedCarrierStatus;
  expectedInternalStatus?: OrderStatus;
  courierName?: string;
  courierPhone?: string;
  currentLocation?: string;
  attemptsCount: number;
  codAmount?: number;
  goodsAmount?: number;
  webhookCollectedCod?: number;
  webhookCodDiff?: number;
  isConfirmedDelivery?: boolean;
  deliveryType?: string;
  exceptionCode?: number | null;
  exceptionReason?: string;
  translatedExceptionReason?: string;
  deliveryPromiseDate?: string;
  formattedPromiseDate?: string;
  receiverName?: string;
  receiverPhone?: string;
  receiverSecondPhone?: string;
  dropOffAddressLine?: string;
  bostaDeliveryId?: string;
  allowToOpenPackage?: boolean;
  notes?: string;
  lastUpdatedAt?: string;
  formattedLastUpdatedAt?: string;
}

export interface OrderCarrierExceptionAlert {
  hasAlert: boolean;
  reasonText?: string;
  exceptionCode?: number | null;
  exceptionCategoryLabel?: string;
  promiseDateText?: string;
  attemptsCount: number;
  maxAttempts: number;
  isUrgentBeforeReturn: boolean;
  severity: 'warning' | 'danger' | 'info';
}

const BOSTA_EXCEPTION_DICTIONARY: Array<{ pattern: RegExp; arabic: string }> = [
  { pattern: /customer\s*postponed|postponed\s*by\s*customer|rescheduled\s*by\s*customer/i, arabic: 'العميل طلب تأجيل موعد الاستلام' },
  { pattern: /postponed|rescheduled|delay/i, arabic: 'تم تأجيل موعد التوصيل' },
  { pattern: /phone\s*switched\s*off|switched\s*off|closed\s*phone|mobile\s*off/i, arabic: 'هاتف العميل مغلق' },
  { pattern: /no\s*answer|customer\s*not\s*answering|didn'?t\s*answer|unreachable|not\s*reachable/i, arabic: 'العميل لا يرد على اتصال المندوب' },
  { pattern: /wrong\s*phone|invalid\s*phone|incorrect\s*number/i, arabic: 'رقم هاتف العميل غير صحيح' },
  { pattern: /wrong\s*address|invalid\s*address|address\s*not\s*clear|incomplete\s*address|missing\s*address/i, arabic: 'العنوان غير واضح أو غير مكتمل' },
  { pattern: /customer\s*refused|refused\s*to\s*receive|rejected\s*by\s*customer|refused/i, arabic: 'العميل رفض استلام الشحنة' },
  { pattern: /customer\s*not\s*available|not\s*at\s*home|away/i, arabic: 'العميل غير متواجد في العنوان' },
  { pattern: /no\s*cash|money\s*not\s*ready|cash\s*not\s*available/i, arabic: 'مبلغ التحصيل غير متوفر مع العميل حالياً' },
  { pattern: /cancelled\s*by\s*customer|customer\s*cancelled|canceled\s*by\s*customer/i, arabic: 'العميل طلب إلغاء الطلب' },
  {
    pattern:
      /out\s*of[\s\w-]*coverage|out\s*of[\s\w-]*zone|out\s*of[\s\w-]*service\s*area|uncovered\s*(?:area|zone|city|region)|(?:area|zone|address|location)\s*(?:is\s*)?not\s*covered|coverage\s*area|خارج[\s_-]*نطاق[\s_-]*التغطي|خارج[\s_-]*التغطي|منطقة[\s_-]*غير[\s_-]*مغطاة/i,
    arabic: 'خارج نطاق التغطية (العنوان خارج نطاق تغطية المندوب)',
  },
  { pattern: /bad\s*weather|weather\s*conditions/i, arabic: 'تأجيل بسبب ظروف الطقس' },
  { pattern: /damaged|broken/i, arabic: 'مشكلة في سلامة الطرد' },
  { pattern: /open\s*package\s*not\s*allowed/i, arabic: 'العميل طلب فتح الشحنة وغير مسموح بالفتح' },
];

export const BOSTA_EXCEPTION_CODES: Record<number, { arabic: string; categoryLabel: string }> = {
  1: { arabic: 'العميل لا يرد على الهاتف', categoryLabel: 'مشكلة اتصال' },
  2: { arabic: 'هاتف العميل مغلق أو غير متاح', categoryLabel: 'مشكلة اتصال' },
  3: { arabic: 'رقم الهاتف غير صحيح', categoryLabel: 'تعديل رقم' },
  4: { arabic: 'العنوان غير واضح أو غير مكتمل', categoryLabel: 'تعديل عنوان' },
  5: { arabic: 'العميل غير متواجد في العنوان', categoryLabel: 'إعادة جدولة' },
  6: { arabic: 'العميل طلب تأجيل موعد الاستلام', categoryLabel: 'تأجيل عميل' },
  7: { arabic: 'العميل رفض استلام الشحنة', categoryLabel: 'رفض استلام' },
  8: { arabic: 'العميل طلب فتح الشحنة وغير مسموح بالفتح', categoryLabel: 'مشكلة معاينة' },
  9: { arabic: 'مبلغ التحصيل غير متوفر مع العميل حالياً', categoryLabel: 'توفير كاش' },
  10: { arabic: 'العميل طلب إلغاء الطلب', categoryLabel: 'طلب إلغاء' },
  11: { arabic: 'العنوان خارج نطاق تغطية المندوب', categoryLabel: 'خارج التغطية' },
  12: { arabic: 'فشل الوصول للعميل في الموعد المحدد', categoryLabel: 'تعذر تسليم' },
  13: { arabic: 'تم تعديل عنوان أو بيانات الشحنة', categoryLabel: 'تعديل بيانات' },
  20: { arabic: 'تأجيل بسبب ظروف تشغيلية أو الطقس', categoryLabel: 'تأجيل تشغيلي' },
  21: { arabic: 'تلف أو فقدان أثناء النقل', categoryLabel: 'سلامة الشحنة' },
};

export function translateBostaExceptionCode(code?: number | string | null): { arabic: string; categoryLabel: string } | null {
  if (code === undefined || code === null || String(code).trim() === '') return null;
  const num = Number(code);
  if (!Number.isFinite(num)) return null;
  return BOSTA_EXCEPTION_CODES[num] || null;
}

export function translateBostaExceptionReason(rawReason?: string | null): string {
  const cleaned = String(rawReason ?? '').trim();
  if (!cleaned) return '';

  // Ignore generic state labels that aren't true exception reasons
  const lower = cleaned.toLowerCase();
  if (
    [
      'delivered',
      'exchanged',
      'exchanged & returned',
      'exchanged and returned',
      'returned to business',
      'returned to origin',
      'pickup requested',
      'in transit',
      'created',
      'package received',
      'out for delivery',
    ].includes(lower)
  ) {
    return '';
  }

  for (const entry of BOSTA_EXCEPTION_DICTIONARY) {
    if (entry.pattern.test(cleaned)) {
      return entry.arabic;
    }
  }

  return cleaned;
}

export function parseCarrierDateValue(value?: string | number | Date | null): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number') {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const str = String(value).trim();
  if (!str) return null;
  // Bosta sends deliveryPromiseDate formatted as DD-MM-YYYY (e.g., 23-02-2023)
  const ddmmyyyy = str.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (ddmmyyyy) {
    const [, dd, mm, yyyy] = ddmmyyyy;
    const d = new Date(`${yyyy}-${mm}-${dd}T12:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const dt = new Date(str);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function formatArabicPromiseDate(value?: string | number | Date | null): string {
  if (!value) return '';
  const dt = parseCarrierDateValue(value);
  if (!dt) {
    return typeof value === 'string' ? value.trim() : '';
  }
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  const diffDays = Math.round((targetStart - todayStart) / (24 * 60 * 60 * 1000));

  try {
    const shortDate = new Intl.DateTimeFormat('ar-EG', {
      day: 'numeric',
      month: 'short',
    }).format(dt);
    if (diffDays === 0) return `اليوم (${shortDate})`;
    if (diffDays === 1) return `غداً (${shortDate})`;
    if (diffDays === 2) return `بعد غد (${shortDate})`;
    return shortDate;
  } catch {
    return dt.toLocaleDateString('ar-EG');
  }
}

export type WhatsAppMessageTemplateType = 'tracking' | 'out_for_delivery' | 'followup';

const BOSTA_CODE_LABELS: Record<number, { arabic: string; tone: TrackingTone; stage: 1 | 2 | 3 | 4 }> = {
  10: { arabic: 'تم طلب الاستلام (تجهيز البوليصة)', tone: 'info', stage: 1 },
  11: { arabic: 'في انتظار استلام المندوب من التاجر', tone: 'info', stage: 1 },
  20: { arabic: 'تم استلام الشحنة من التاجر', tone: 'info', stage: 2 },
  21: { arabic: 'وصلت الشحنة إلى مخزن الفرز', tone: 'info', stage: 2 },
  22: { arabic: 'جاري النقل بين الفروع', tone: 'info', stage: 2 },
  23: { arabic: 'وصلت لمركز التوزيع بالمحافظة', tone: 'info', stage: 2 },
  24: { arabic: 'في الطريق / قيد الفرز', tone: 'info', stage: 2 },
  30: { arabic: 'في انتظار التوزيع على خط السير', tone: 'info', stage: 2 },
  40: { arabic: 'خرجت الشحنة مع المندوب للتوصيل', tone: 'info', stage: 3 },
  41: { arabic: 'المندوب في الطريق للعميل', tone: 'info', stage: 3 },
  42: { arabic: 'تم جدولة محاولة توصيل جديدة', tone: 'warning', stage: 3 },
  45: { arabic: 'تم تسليم الشحنة للعميل بنجاح', tone: 'success', stage: 4 },
  46: { arabic: 'جاري إرجاع الشحنة للتاجر', tone: 'danger', stage: 4 },
  47: { arabic: 'تم إرجاع الشحنة للمخزن / التاجر', tone: 'danger', stage: 4 },
  48: { arabic: 'الشحنة مؤجلة / تتطلب متابعة', tone: 'warning', stage: 3 },
  49: { arabic: 'تم إلغاء البوليصة', tone: 'danger', stage: 4 },
  100: { arabic: 'شحنة جديدة مسجلة', tone: 'neutral', stage: 1 },
};

export function formatArabicDateTime(value?: string | number | Date | null): string {
  if (!value) return '';
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) {
    return typeof value === 'string' ? value : '';
  }
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return dt.toLocaleString('ar-EG');
  }
}

export function translateCarrierStatus(
  rawStatus?: unknown,
  code?: number | string | null,
  isTurbo: boolean = false
): TranslatedCarrierStatus {
  const raw = String(rawStatus ?? '').trim();
  const norm = raw.toLowerCase();
  const numCode = code !== undefined && code !== null && code !== '' ? Number(code) : NaN;

  if (!isTurbo && Number.isFinite(numCode) && BOSTA_CODE_LABELS[numCode]) {
    const mapped = BOSTA_CODE_LABELS[numCode];
    return {
      arabic: mapped.arabic,
      raw: raw || mapped.arabic,
      tone: mapped.tone,
      stage: mapped.stage,
    };
  }

  if (isTurbo && Number.isFinite(numCode)) {
    if (numCode === 3) return { arabic: 'تم تسليم الشحنة للعميل بنجاح', raw: raw || 'Delivered', tone: 'success', stage: 4 };
    if (numCode === 4) return { arabic: 'مرتجع جزئي', raw: raw || 'Partial Return', tone: 'warning', stage: 4 };
    if (numCode === 5) return { arabic: 'مرتجع / راجع للتاجر', raw: raw || 'Returned', tone: 'danger', stage: 4 };
    if (numCode === 6) return { arabic: 'خرجت مع المندوب للتوصيل', raw: raw || 'Out for delivery', tone: 'info', stage: 3 };
    if (numCode === 10) return { arabic: 'فشل التوصيل / مؤجلة', raw: raw || 'Failed', tone: 'warning', stage: 3 };
    if (numCode === 12) return { arabic: 'تم إلغاء الشحنة', raw: raw || 'Cancelled', tone: 'danger', stage: 4 };
    if (numCode === 1 || numCode === 2) return { arabic: 'تم الاستلام وقيد النقل', raw: raw || 'In transit', tone: 'info', stage: 2 };
  }

  if (!norm) {
    return { arabic: 'قيد المتابعة', raw: '', tone: 'neutral', stage: 1 };
  }

  if (isExchangedAndReturnedStatusText(norm)) {
    return {
      arabic: 'تم الاستبدال مع العميل واستلام الطرد القديم المرتجع ✅',
      raw,
      tone: 'success',
      stage: 4,
    };
  }

  if (isExchangedStatusText(norm)) {
    return {
      arabic: norm.includes('returning')
        ? 'تم الاستبدال مع العميل وجاري إرجاع الطرد القديم للمخزن'
        : 'تم الاستبدال مع العميل بنجاح',
      raw,
      tone: 'success',
      stage: 4,
    };
  }

  if (
    (norm.includes('deliver') && !norm.includes('out for') && !norm.includes('heading') && !norm.includes('attempt') && !norm.includes('fail') && !norm.includes('re-deliver')) ||
    norm.includes('تم التسليم') ||
    norm.includes('تم التوصيل') ||
    norm.includes('تم التحصيل')
  ) {
    return { arabic: 'تم تسليم الشحنة للعميل بنجاح', raw, tone: 'success', stage: 4 };
  }

  if (norm.includes('terminat') || norm.includes('cancel') || norm.includes('ملغي') || norm.includes('ملغى') || norm.includes('إلغاء')) {
    return { arabic: 'تم إلغاء الشحنة', raw, tone: 'danger', stage: 4 };
  }

  if (norm.includes('returning') || norm.includes('return') || norm.includes('rto') || norm.includes('مرتجع') || norm.includes('إرجاع') || norm.includes('مرفوض')) {
    const isReturning = norm.includes('returning') || norm.includes('to sender') || norm.includes('to business');
    return {
      arabic: isReturning ? 'مرتجع — في طريق العودة للتاجر' : 'مرتجع / عائدة للتاجر',
      raw,
      tone: 'danger',
      stage: 4,
    };
  }

  if (norm.includes('lost') || norm.includes('damag') || norm.includes('مفقود') || norm.includes('تالف')) {
    return { arabic: 'شحنة مفقودة أو تالفة', raw, tone: 'danger', stage: 4 };
  }

  if (
    norm.includes('postpon') ||
    norm.includes('delay') ||
    norm.includes('exception') ||
    norm.includes('action required') ||
    norm.includes('failed') ||
    norm.includes('unsuccessful') ||
    norm.includes('مؤجل') ||
    norm.includes('تأجيل') ||
    norm.includes('فشل')
  ) {
    return { arabic: 'مؤجلة / تتطلب متابعة مع العميل', raw, tone: 'warning', stage: 3 };
  }

  if (
    norm.includes('out for delivery') ||
    norm.includes('heading to customer') ||
    norm.includes('with courier') ||
    norm.includes('مع المندوب') ||
    norm.includes('جاري التوصيل') ||
    norm.includes('خرج للتسليم')
  ) {
    return { arabic: 'خرجت الشحنة مع المندوب للتوصيل', raw, tone: 'info', stage: 3 };
  }

  if (norm.includes('waiting for route') || norm.includes('route') || norm.includes('خط السير')) {
    return { arabic: 'في انتظار التوزيع على خط السير', raw, tone: 'info', stage: 2 };
  }

  if (
    norm.includes('in transit') ||
    norm.includes('transit') ||
    norm.includes('warehouse') ||
    norm.includes('hub') ||
    norm.includes('sorting') ||
    norm.includes('في الطريق') ||
    norm.includes('المخزن')
  ) {
    return { arabic: 'في الطريق / بمخزن الفرز', raw, tone: 'info', stage: 2 };
  }

  if (norm.includes('picked up') || norm.includes('received') || norm.includes('package received') || norm.includes('تم الاستلام')) {
    return { arabic: 'تم استلام الشحنة من التاجر', raw, tone: 'info', stage: 2 };
  }

  if (norm.includes('pickup requested') || norm.includes('created') || norm.includes('new') || norm.includes('request')) {
    return { arabic: 'تم طلب الاستلام (تجهيز البوليصة)', raw, tone: 'info', stage: 1 };
  }

  // Fallback: if already Arabic text (e.g. from Turbo), keep it cleanly
  if (/[\u0600-\u06FF]/.test(raw)) {
    return { arabic: raw, raw, tone: 'info', stage: 2 };
  }

  return { arabic: raw, raw, tone: 'neutral', stage: 2 };
}

function readTimelineEventTitle(ev: any): string {
  if (!ev || typeof ev !== 'object') return String(ev || '').trim();
  const candidates = [
    ev.value,
    ev.state?.value,
    typeof ev.state === 'string' ? ev.state : '',
    ev.statusArabic,
    ev.status?.value,
    typeof ev.status === 'string' ? ev.status : '',
    ev.externalStatus,
    ev.message,
    ev.action,
    ev.title,
    ev.description,
    ev.name,
  ];
  for (const c of candidates) {
    const s = String(c ?? '').trim();
    if (s) return s;
  }
  return '';
}

function readTimelineEventDate(ev: any): string {
  if (!ev || typeof ev !== 'object') return '';
  const candidates = [
    ev.date,
    ev.timestamp,
    ev.createdAt,
    ev.created_at,
    ev.updatedAt,
    ev.updated_at,
    ev.eventAt,
    ev.time,
  ];
  for (const c of candidates) {
    const s = String(c ?? '').trim();
    if (s) return s;
  }
  return '';
}

export function extractNormalizedTimeline(
  trackData: any,
  localTimeline?: any[],
  isTurbo: boolean = false
): NormalizedTimelineEvent[] {
  const rawCarrierEvents: any[] = Array.isArray(trackData?.timeline)
    ? trackData.timeline
    : Array.isArray(trackData?.TransitEvents)
    ? trackData.TransitEvents
    : Array.isArray(trackData?.history)
    ? trackData.history
    : Array.isArray(trackData?.events)
    ? trackData.events
    : Array.isArray(trackData?.stateHistory)
    ? trackData.stateHistory
    : Array.isArray(trackData?.deliveryStates)
    ? trackData.deliveryStates
    : [];

  const normalized: NormalizedTimelineEvent[] = [];

  rawCarrierEvents.forEach((ev, idx) => {
    const rawLabel = readTimelineEventTitle(ev);
    const code = ev?.code ?? ev?.state?.code ?? ev?.statusCode ?? null;
    const timestamp = readTimelineEventDate(ev);
    const done =
      typeof ev?.done === 'boolean'
        ? ev.done
        : typeof ev?.completed === 'boolean'
        ? ev.completed
        : Boolean(timestamp);
    const translated = translateCarrierStatus(rawLabel, code, isTurbo);
    const rawReason = String(ev?.reason || ev?.exceptionReason || ev?.notes || ev?.comment || '').trim();
    const reason = (isTurbo ? rawReason : translateBostaExceptionReason(rawReason) || rawReason) || undefined;
    const location =
      String(ev?.hub?.name || ev?.hub || ev?.currentHub?.name || ev?.location || ev?.city || '').trim() ||
      undefined;

    normalized.push({
      id: `carrier_${idx}_${code ?? ''}_${rawLabel}`,
      rawLabel: rawLabel || translated.raw,
      arabicLabel: translated.arabic || 'تحديث حالة الشحنة',
      code,
      timestamp: timestamp || undefined,
      formattedDate: timestamp ? formatArabicDateTime(timestamp) : undefined,
      done,
      tone: translated.tone,
      reason,
      location,
      source: 'carrier',
    });
  });

  if (Array.isArray(localTimeline) && localTimeline.length > 0) {
    localTimeline.forEach((ev, idx) => {
      const rawLabel = readTimelineEventTitle(ev);
      const timestamp = readTimelineEventDate(ev);
      const code = ev?.externalCode ?? ev?.code ?? null;
      const translated = translateCarrierStatus(rawLabel, code, isTurbo);
      const duplicate = normalized.some(
        (existing) =>
          (existing.timestamp && timestamp && existing.timestamp.slice(0, 16) === timestamp.slice(0, 16)) ||
          (existing.done && existing.arabicLabel === translated.arabic)
      );
      if (!duplicate && rawLabel) {
        const rawLocalReason = ev?.reason ? String(ev.reason) : '';
        normalized.push({
          id: `local_${idx}_${ev?.eventKey || timestamp || rawLabel}`,
          rawLabel,
          arabicLabel: translated.arabic,
          code,
          timestamp: timestamp || undefined,
          formattedDate: timestamp ? formatArabicDateTime(timestamp) : undefined,
          done: true,
          tone: translated.tone,
          reason: (isTurbo ? rawLocalReason : translateBostaExceptionReason(rawLocalReason) || rawLocalReason) || undefined,
          source: 'local',
        });
      }
    });
  }

  return normalized;
}

export function extractTrackingSummary(
  trackData: any,
  order?: Order | null,
  isTurbo: boolean = false
): NormalizedTrackingSummary {
  const rawState =
    trackData?.state?.value ??
    (typeof trackData?.state === 'string' ? trackData.state : undefined) ??
    trackData?.status_ar ??
    trackData?.statusArabic ??
    trackData?.status ??
    order?.bostaStatus ??
    (order?.status ? order.status.replace(/_/g, ' ') : '');

  const rawCode =
    trackData?.state?.code ??
    trackData?.status_code ??
    trackData?.statusCode ??
    order?.bostaStatusCode ??
    null;

  const deliveryType =
    unwrapBostaDeliveryType(trackData?.type) ||
    unwrapBostaDeliveryType(order?.bostaDeliveryType) ||
    (order?.shipmentType === 'exchange' || order?.orderType === 'exchange' ? 'EXCHANGE' : '') ||
    undefined;

  const status = translateCarrierStatus(rawState, rawCode, isTurbo);

  const expectedInternalStatus = isTurbo
    ? mapTurboStatus(rawCode, rawState)
    : mapBostaStatus(rawState, Number.isFinite(Number(rawCode)) ? Number(rawCode) : null, {
        deliveryType,
      });

  const courierName =
    String(
      trackData?.starName ||
        trackData?.courier_name ||
        trackData?.courier?.name ||
        trackData?.deliveryStar?.name ||
        trackData?.captain_name ||
        trackData?.driver_name ||
        ''
    ).trim() || undefined;

  const courierPhone =
    String(
      trackData?.starPhone ||
        trackData?.courier_phone ||
        trackData?.courier?.phone ||
        trackData?.deliveryStar?.phone ||
        trackData?.captain_number1 ||
        trackData?.driver_phone ||
        ''
    ).trim() || undefined;

  const hubName = String(
    trackData?.currentHub?.name ||
      trackData?.hub?.name ||
      trackData?.currentBranch ||
      ''
  ).trim();
  const dropCity = String(
    trackData?.dropOffAddress?.city?.name ||
      trackData?.dropOffAddress?.cityOtherName ||
      trackData?.government ||
      trackData?.city ||
      order?.governorate ||
      order?.shippingArea ||
      ''
  ).trim();
  const dropDistrict = String(
    trackData?.dropOffAddress?.district?.name ||
      trackData?.dropOffAddress?.zone?.name ||
      order?.city ||
      ''
  ).trim();

  const locationParts = [hubName, [dropCity, dropDistrict].filter(Boolean).join(' · ')].filter(Boolean);
  const currentLocation = locationParts[0] || undefined;

  const explicitTrackAttempts =
    trackData?.deliveryAttemptsCount ??
    trackData?.attemptsCount ??
    trackData?.numberOfAttempts ??
    trackData?.attempts_count ??
    trackData?.delivery_attempts ??
    trackData?.attempts;

  const trackTimeline =
    (Array.isArray(trackData?.timeline) && trackData.timeline) ||
    (Array.isArray(trackData?.TransitEvents) && trackData.TransitEvents) ||
    (Array.isArray(trackData?.history) && trackData.history) ||
    (Array.isArray(trackData?.events) && trackData.events) ||
    (Array.isArray(trackData?.stateHistory) && trackData.stateHistory) ||
    (Array.isArray(trackData?.deliveryStates) && trackData.deliveryStates) ||
    (Array.isArray((order as any)?.shipmentTimeline) ? (order as any).shipmentTimeline : undefined);

  const attemptsCount = deriveDeliveryAttemptsCount({
    explicitCount: explicitTrackAttempts,
    timeline: trackTimeline,
    status: expectedInternalStatus || order?.status,
    stateCode: rawCode,
    stateValue: rawState,
    previousCount: Math.max(
      Number(order?.deliveryAttempts) || 0,
      Number(order?.codOperations?.attemptsCount) || 0
    ),
  });

  const codRaw = trackData?.cod ?? trackData?.cashOnDelivery ?? trackData?.order_price ?? order?.totalAmountOverride ?? order?.totalPrice;
  const codAmount =
    codRaw !== undefined && codRaw !== null && Number.isFinite(Number(codRaw))
      ? Number(codRaw)
      : undefined;

  let timelineLatestReason = '';
  if (Array.isArray(trackTimeline)) {
    for (let i = trackTimeline.length - 1; i >= 0; i--) {
      const ev = trackTimeline[i];
      const candidate = String(
        ev?.exceptionReason || ev?.reason || ev?.delayReason || ev?.returnReason || ''
      ).trim();
      if (candidate) {
        timelineLatestReason = candidate;
        break;
      }
    }
  }

  const exceptionReason =
    String(
      trackData?.exceptionReason ||
        trackData?.latestExceptionReason ||
        trackData?.returnReason ||
        trackData?.return_reason ||
        trackData?.delay_reason ||
        trackData?.delayReason ||
        trackData?.state?.exceptionReason ||
        trackData?.state?.reason ||
        trackData?.reason ||
        timelineLatestReason ||
        order?.bostaReason ||
        ''
    ).trim() || undefined;

  const rawExceptionCode =
    trackData?.exceptionCode ??
    trackData?.state?.exceptionCode ??
    order?.bostaExceptionCode;
  const exceptionCode =
    rawExceptionCode !== undefined && rawExceptionCode !== null && String(rawExceptionCode).trim() !== '' && Number.isFinite(Number(rawExceptionCode))
      ? Number(rawExceptionCode)
      : null;

  const isConfirmedDelivery =
    typeof trackData?.isConfirmedDelivery === 'boolean'
      ? trackData.isConfirmedDelivery
      : typeof order?.bostaIsConfirmedDelivery === 'boolean'
      ? order.bostaIsConfirmedDelivery
      : undefined;


  const webhookCollectedCod =
    order?.bostaWebhookCollectedCod !== undefined && Number.isFinite(Number(order.bostaWebhookCollectedCod))
      ? Number(order.bostaWebhookCollectedCod)
      : undefined;
  const webhookCodDiff =
    order?.bostaWebhookCodDiff !== undefined && Number.isFinite(Number(order.bostaWebhookCodDiff))
      ? Number(order.bostaWebhookCodDiff)
      : undefined;

  const codeMappedException = !isTurbo ? translateBostaExceptionCode(exceptionCode) : null;
  const translatedExceptionReason = exceptionReason
    ? (isTurbo ? exceptionReason : translateBostaExceptionReason(exceptionReason) || exceptionReason)
    : (codeMappedException?.arabic || undefined);

  const deliveryPromiseDate =
    String(
      trackData?.deliveryPromiseDate ||
        trackData?.promiseDate ||
        trackData?.nextAttemptDate ||
        trackData?.scheduledDate ||
        trackData?.rescheduledDate ||
        trackData?.state?.deliveryPromiseDate ||
        trackData?.state?.nextAttemptDate ||
        order?.bostaPromiseDate ||
        ''
    ).trim() || undefined;

  const formattedPromiseDate = deliveryPromiseDate
    ? formatArabicPromiseDate(deliveryPromiseDate)
    : undefined;

  const receiverFirst = String(trackData?.receiver?.firstName || '').trim();
  const receiverLast = String(trackData?.receiver?.lastName || '').trim();
  const receiverCombined = [receiverFirst, receiverLast].filter(Boolean).join(' ').trim();
  const receiverName = receiverCombined || String(trackData?.receiver?.fullName || order?.customerName || '').trim() || undefined;
  const receiverPhone = String(trackData?.receiver?.phone || order?.customerPhone || '').trim() || undefined;
  const receiverSecondPhone = String(trackData?.receiver?.secondPhone || order?.customerPhone2 || (order as any)?.secondaryPhone || '').trim() || undefined;
  const dropOffAddressLine = String(
    trackData?.dropOffAddress?.firstLine ||
      trackData?.dropOffAddress?.secondLine ||
      order?.customerAddress ||
      ''
  ).trim() || undefined;

  const bostaDeliveryId =
    String(trackData?._id || trackData?.id || order?.bostaDeliveryId || '').trim() || undefined;

  const allowToOpenPackage =
    typeof trackData?.allowToOpenPackage === 'boolean'
      ? trackData.allowToOpenPackage
      : (order as any)?.allowOpenShipment;

  const notes = String(trackData?.notes || order?.shippingNotes || order?.notes || '').trim() || undefined;

  const lastUpdatedAt =
    String(
      trackData?.updatedAt ||
        trackData?.last_update ||
        trackData?.timestamp ||
        trackData?.createdAt ||
        order?.lastShippingEventAt ||
        order?.updatedAt ||
        ''
    ).trim() || undefined;

  return {
    status,
    expectedInternalStatus,
    courierName,
    courierPhone,
    currentLocation,
    attemptsCount,
    codAmount,
    goodsAmount:
      Number(trackData?.goodsInfo?.amount) > 0
        ? Number(trackData.goodsInfo.amount)
        : Number(order?.insuranceBaseValue) > 0
          ? Number(order?.insuranceBaseValue)
          : undefined,
    webhookCollectedCod,
    webhookCodDiff,
    isConfirmedDelivery,
    deliveryType,
    exceptionCode,
    exceptionReason,
    translatedExceptionReason,
    deliveryPromiseDate,
    formattedPromiseDate,
    receiverName,
    receiverPhone,
    receiverSecondPhone,
    dropOffAddressLine,
    bostaDeliveryId,
    allowToOpenPackage,
    notes,
    lastUpdatedAt,
    formattedLastUpdatedAt: lastUpdatedAt ? formatArabicDateTime(lastUpdatedAt) : undefined,
  };
}

export function buildCustomerWhatsAppMessage(
  template: WhatsAppMessageTemplateType,
  params: {
    customerName?: string;
    orderNumber?: string;
    trackingNumber: string;
    trackingUrl: string;
    carrierDisplayName: string;
    totalPrice?: number;
    storeName?: string;
    courierPhone?: string;
  }
): string {
  const customer = params.customerName || 'عميلنا العزيز';
  const orderRef = params.orderNumber ? `#${params.orderNumber}` : '';
  const priceLine = params.totalPrice !== undefined && params.totalPrice > 0
    ? `💰 *المبلغ المطلوب عند الاستلام:* ${params.totalPrice} ج.م\n`
    : '';
  const signOff = params.storeName ? `*${params.storeName}* ❤️` : 'فريق خدمة العملاء ❤️';

  if (template === 'out_for_delivery') {
    return (
      `مرحباً ${customer} 👋،\n` +
      `نبلغك بأن شحنة طلبك ${orderRef} خرجت اليوم للتوصيل مع مندوب *${params.carrierDisplayName}* 🚚\n\n` +
      `📋 *رقم البوليصة:* ${params.trackingNumber}\n` +
      priceLine +
      (params.courierPhone ? `📞 *رقم المندوب:* ${params.courierPhone}\n` : '') +
      `🔗 *رابط التتبع المباشر:*\n${params.trackingUrl}\n\n` +
      `يرجى التواجد والرد على اتصال المندوب، شكراً لتسوقك من ${signOff}`
    );
  }

  if (template === 'followup') {
    return (
      `أهلاً بك أ/ ${customer} 👋،\n` +
      `نتابع معك بخصوص شحنة طلبك ${orderRef} مع شركة *${params.carrierDisplayName}* (${params.trackingNumber}).\n` +
      `هل الموعد الحالي مناسب للاستلام أم تفضل تنسيق موعد آخر مع شركة الشحن؟\n\n` +
      `🔗 *متابعة الشحنة:*\n${params.trackingUrl}\n\n` +
      `تحت أمرك في أي وقت — ${signOff}`
    );
  }

  return (
    `مرحباً ${customer} 👋،\n` +
    `يسعدنا إبلاغك بأنه تم شحن طلبك ${orderRef} عبر *${params.carrierDisplayName}* 🚚✨\n\n` +
    `📋 *رقم البوليصة:* ${params.trackingNumber}\n` +
    priceLine +
    `🔗 *رابط التتبع لشحنتك:*\n${params.trackingUrl}\n\n` +
    `شكراً لثقتكم بنا — ${signOff}`
  );
}

export interface OrderAttemptsDisplayInfo {
  count: number;
  max: number;
  mode: 'carrier' | 'calls';
  label: string;
}

const PRE_SHIPPING_STATUSES = new Set<string>([
  'في_انتظار_المكالمة',
  'جاري_المراجعة',
  'قيد_التنفيذ',
  'مؤكد',
  'مؤجل',
  'مجدول',
]);

export function resolveOrderAttemptsInfo(order: Order): OrderAttemptsDisplayInfo {
  const maxCarrier = Math.max(1, Number(order.maxDeliveryAttempts) || 3);
  const hasCarrierTracking = Boolean(
    order.waybillNumber ||
    order.bostaTrackingNumber ||
    order.turboTrackingNumber ||
    order.bostaDeliveryId
  );
  const isDirectOrPos = isPosOrDirectOrder(order);
  const statusStr = String(order.status || '');
  const isDispatchedStatus = !PRE_SHIPPING_STATUSES.has(statusStr) && statusStr !== 'ملغي';
  const hasExplicitCarrierAttempts =
    Number(order.deliveryAttempts) > 0 ||
    Number(order.codOperations?.attemptsCount) > 0;

  if (!isDirectOrPos && (isDispatchedStatus || hasCarrierTracking || hasExplicitCarrierAttempts)) {
    const derived = deriveDeliveryAttemptsCount({
      timeline: (order as any).shipmentTimeline,
      status: order.status,
      stateCode: (order as any).bostaStatusCode ?? (order as any).turboStatus,
      stateValue: (order as any).bostaStatus,
      previousCount: Math.max(
        Number(order.deliveryAttempts) || 0,
        Number(order.codOperations?.attemptsCount) || 0
      ),
    });
    const carrierName = order.shippingCompany || (order.turboTrackingNumber ? 'تربو' : 'بوسطة');
    return {
      count: derived,
      max: maxCarrier,
      mode: 'carrier',
      label:
        derived === 0
          ? `محاولات توصيل ${carrierName}: لم تبدأ محاولات التوصيل بعد (0/${maxCarrier})`
          : `محاولات توصيل ${carrierName}: ${derived} من ${maxCarrier}`,
    };
  }

  const callCount = Array.isArray(order.callAttempts) ? order.callAttempts.length : 0;
  return {
    count: callCount,
    max: 3,
    mode: 'calls',
    label:
      callCount === 0
        ? 'محاولات تأكيد الطلب (المكالمات): لم تتم أي محاولة بعد (0/3)'
        : `محاولات تأكيد الطلب (المكالمات): ${callCount} من 3`,
  };
}

const DELIVERED_FINAL_STATUSES = new Set<string>([
  'تم_التوصيل',
  'تم_توصيلها',
  'تم_التحصيل',
  'مدفوعة',
  'تم_الاستبدال',
]);

const RETURNED_OR_CANCELLED_STATUSES = new Set<string>([
  'مرتجع',
  'مرتجع_جزئي',
  'مرتجع_بعد_الاستلام',
  'تمت_الاعادة_لشركة_الشحن',
  'ملغي',
]);

export function getOrderCarrierExceptionAlert(order: Order): OrderCarrierExceptionAlert {
  const attemptsInfo = resolveOrderAttemptsInfo(order);
  const attemptsCount = attemptsInfo.mode === 'carrier' ? attemptsInfo.count : 0;
  const maxAttempts = attemptsInfo.mode === 'carrier' ? attemptsInfo.max : 3;

  const statusStr = String(order.status || '').trim();
  if (DELIVERED_FINAL_STATUSES.has(statusStr) || statusStr === 'ملغي') {
    return {
      hasAlert: false,
      attemptsCount,
      maxAttempts,
      isUrgentBeforeReturn: false,
      severity: 'info',
    };
  }

  let rawReason = String(order.bostaReason || (order as any).carrierExceptionReason || '').trim();
  if (!rawReason && Array.isArray(order.shipmentTimeline)) {
    for (let i = order.shipmentTimeline.length - 1; i >= 0; i--) {
      const ev = order.shipmentTimeline[i];
      if (ev?.reason && String(ev.reason).trim()) {
        rawReason = String(ev.reason).trim();
        break;
      }
    }
  }

  const rawExceptionCode =
    order.bostaExceptionCode !== undefined && order.bostaExceptionCode !== null
      ? Number(order.bostaExceptionCode)
      : null;
  const mappedCodeInfo = translateBostaExceptionCode(rawExceptionCode);

  const reasonText =
    translateBostaExceptionReason(rawReason) ||
    mappedCodeInfo?.arabic ||
    undefined;
  const rawPromiseDate = String(order.bostaPromiseDate || (order as any).deliveryPromiseDate || '').trim();
  const promiseDateText = rawPromiseDate ? formatArabicPromiseDate(rawPromiseDate) : undefined;

  const bostaStatusLower = String(order.bostaStatus || '').trim().toLowerCase();
  const isBostaExceptionState =
    bostaStatusLower.includes('exception') ||
    bostaStatusLower.includes('postponed') ||
    bostaStatusLower.includes('waiting for customer') ||
    bostaStatusLower.includes('failed') ||
    bostaStatusLower.includes('مؤجل') ||
    bostaStatusLower.includes('تعذر');

  const isReturnedAlready = RETURNED_OR_CANCELLED_STATUSES.has(statusStr);
  const isPostponedOrFailedAttempt =
    statusStr === 'مؤجل' ||
    statusStr === 'فشل_التوصيل' ||
    statusStr === 'فشل_التوصيل_معالجة' ||
    order.bostaStatusCode === 42 ||
    order.bostaStatusCode === 48 ||
    isBostaExceptionState;

  const resolvedReasonText =
    reasonText ||
    (isPostponedOrFailedAttempt
      ? statusStr === 'مؤجل'
        ? 'تم تأجيل موعد التسليم مع العميل — تحتاج متابعة لتأكيد الموعد القادم'
        : 'تعذر تسليم الشحنة في المحاولة السابقة — تحتاج تواصل مع العميل قبل المرتجع'
      : undefined);

  // An active (not yet returned/delivered) shipment on attempt 2 of 3 is 1 failed attempt away from Terminated/Return
  const isUrgentBeforeReturn =
    !isReturnedAlready &&
    attemptsInfo.mode === 'carrier' &&
    ((attemptsCount >= maxAttempts - 1 && attemptsCount < maxAttempts) ||
      (isPostponedOrFailedAttempt && attemptsCount >= 1));

  const hasAlert = Boolean(
    resolvedReasonText ||
      promiseDateText ||
      isUrgentBeforeReturn ||
      isPostponedOrFailedAttempt
  );
  const severity: 'warning' | 'danger' | 'info' =
    isUrgentBeforeReturn || isReturnedAlready
      ? 'danger'
      : resolvedReasonText || isPostponedOrFailedAttempt
      ? 'warning'
      : 'info';

  return {
    hasAlert,
    reasonText: resolvedReasonText,
    exceptionCode: Number.isFinite(rawExceptionCode as number) ? rawExceptionCode : null,
    exceptionCategoryLabel: mappedCodeInfo?.categoryLabel,
    promiseDateText: !isReturnedAlready ? promiseDateText : undefined,
    attemptsCount,
    maxAttempts,
    isUrgentBeforeReturn,
    severity,
  };
}


