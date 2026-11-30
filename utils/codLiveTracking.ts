import { BostaConfig, TurboConfig } from '../types';

export type LiveTrackingNormalizedBucket =
  | 'delivered'
  | 'returned'
  | 'in_transit'
  | 'cancelled'
  | 'unknown'
  | 'error';

export interface LiveTrackingCheckResult {
  trackingKey: string;
  carrier: 'بوسطة' | 'تيربو' | string;
  success: boolean;
  bucket: LiveTrackingNormalizedBucket;
  rawStatus: string;
  arabicLabel: string;
  hubOrCity?: string;
  updatedAt?: string;
  error?: string;
  checkedAt: string;
}

function classifyRawStatus(raw: string): {
  bucket: LiveTrackingNormalizedBucket;
  arabicLabel: string;
} {
  const low = (raw || '').trim().toLowerCase();
  if (!low) return { bucket: 'unknown', arabicLabel: 'غير محدد' };

  if (
    low.includes('delivered') ||
    low.includes('تم التسليم') ||
    low.includes('تم التوصيل') ||
    low.includes('تم التحصيل')
  ) {
    return { bucket: 'delivered', arabicLabel: 'تم التسليم فعلياً' };
  }

  if (
    low.includes('return') ||
    low.includes('rto') ||
    low.includes('مرتجع') ||
    low.includes('إرجاع')
  ) {
    return { bucket: 'returned', arabicLabel: 'مرتجع / راجع للشركة' };
  }

  if (
    low.includes('cancel') ||
    low.includes('terminat') ||
    low.includes('ملغي') ||
    low.includes('إلغاء')
  ) {
    return { bucket: 'cancelled', arabicLabel: 'ملغي' };
  }

  if (
    low.includes('transit') ||
    low.includes('picked') ||
    low.includes('heading') ||
    low.includes('route') ||
    low.includes('hub') ||
    low.includes('warehouse') ||
    low.includes('قيد التوصيل') ||
    low.includes('في المخزن') ||
    low.includes('خرج للتسليم')
  ) {
    return { bucket: 'in_transit', arabicLabel: raw || 'قيد التشغيل بالشركة' };
  }

  return { bucket: 'unknown', arabicLabel: raw };
}

export async function checkLiveShipmentStatus(params: {
  trackingKey: string;
  carrierHint?: string;
  bostaConfig?: BostaConfig;
  turboConfig?: TurboConfig;
}): Promise<LiveTrackingCheckResult> {
  const { trackingKey, carrierHint = 'بوسطة', bostaConfig, turboConfig } = params;
  const nowIso = new Date().toISOString();
  const cleanTracking = (trackingKey || '').trim();
  const lowCarrier = carrierHint.toLowerCase();
  const isTurbo = lowCarrier.includes('تيربو') || lowCarrier.includes('تربو') || lowCarrier.includes('turbo');

  if (!cleanTracking) {
    return {
      trackingKey: cleanTracking,
      carrier: carrierHint,
      success: false,
      bucket: 'error',
      rawStatus: '',
      arabicLabel: 'رقم بوليصة فارغ',
      error: 'رقم التتبع فارغ',
      checkedAt: nowIso
    };
  }

  try {
    if (isTurbo) {
      const res = await fetch('/api/shipping/turbo/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          authentication_key: turboConfig?.authenticationKey || '',
          main_client_code: turboConfig?.mainClientCode || 74068,
          remote_shipment_id: cleanTracking,
          staging: turboConfig?.environment === 'staging'
        })
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.success === false) {
        return {
          trackingKey: cleanTracking,
          carrier: 'تيربو',
          success: false,
          bucket: 'error',
          rawStatus: '',
          arabicLabel: 'تعذر الفحص',
          error: json?.error || 'لم يتم العثور على الشحنة في تيربو',
          checkedAt: nowIso
        };
      }
      const rawStatus = String(json.statusArabic || json.status || json.trackingInfo?.status || '');
      const classified = classifyRawStatus(rawStatus);
      return {
        trackingKey: cleanTracking,
        carrier: 'تيربو',
        success: true,
        bucket: classified.bucket,
        rawStatus,
        arabicLabel: classified.arabicLabel,
        hubOrCity: json.trackingInfo?.government || json.trackingInfo?.city || undefined,
        updatedAt: json.trackingInfo?.last_update || nowIso,
        checkedAt: nowIso
      };
    }

    // Default: Bosta API tracking endpoint
    const q = new URLSearchParams();
    if (bostaConfig?.apiKey) q.append('apiKey', bostaConfig.apiKey);
    if (bostaConfig?.environment === 'staging') q.append('staging', 'true');
    const queryStr = q.toString() ? `?${q.toString()}` : '';

    const res = await fetch(
      `/api/bosta/deliveries/track/${encodeURIComponent(cleanTracking)}${queryStr}`
    );
    const json = await res.json().catch(() => null);
    if (!res.ok || !json || json.success === false) {
      return {
        trackingKey: cleanTracking,
        carrier: 'بوسطة',
        success: false,
        bucket: 'error',
        rawStatus: '',
        arabicLabel: 'تعذر الفحص',
        error: json?.error || 'تعذر جلب الحالة الحية من بوسطة',
        checkedAt: nowIso
      };
    }

    const trackingObj = json.tracking || json.data || {};
    const rawStatus = String(
      trackingObj.state?.value ||
        trackingObj.state ||
        trackingObj.status ||
        json.statusArabic ||
        ''
    );
    const classified = classifyRawStatus(rawStatus);
    return {
      trackingKey: cleanTracking,
      carrier: 'بوسطة',
      success: true,
      bucket: classified.bucket,
      rawStatus,
      arabicLabel: classified.arabicLabel,
      hubOrCity: trackingObj.currentHub?.name || trackingObj.dropOffAddress?.city?.name || undefined,
      updatedAt: trackingObj.updatedAt || trackingObj.timestamp || nowIso,
      checkedAt: nowIso
    };
  } catch (err: unknown) {
    return {
      trackingKey: cleanTracking,
      carrier: isTurbo ? 'تيربو' : 'بوسطة',
      success: false,
      bucket: 'error',
      rawStatus: '',
      arabicLabel: 'خطأ اتصال',
      error: err instanceof Error ? err.message : 'فشل الاتصال بخادم شركة الشحن',
      checkedAt: nowIso
    };
  }
}

export async function runLiveTrackingBatch(params: {
  items: Array<{ trackingKey: string; carrierHint?: string }>;
  bostaConfig?: BostaConfig;
  turboConfig?: TurboConfig;
  maxItems?: number;
  onItemComplete?: (
    itemResult: LiveTrackingCheckResult,
    completedCount: number,
    totalCount: number
  ) => void;
}): Promise<Record<string, LiveTrackingCheckResult>> {
  const { items, bostaConfig, turboConfig, maxItems = 15, onItemComplete } = params;
  const uniqueMap = new Map<string, { trackingKey: string; carrierHint?: string }>();
  for (const it of items) {
    const k = (it.trackingKey || '').trim().toUpperCase();
    if (k && !uniqueMap.has(k)) {
      uniqueMap.set(k, { trackingKey: it.trackingKey.trim(), carrierHint: it.carrierHint });
    }
    if (uniqueMap.size >= maxItems) break;
  }

  const queue = Array.from(uniqueMap.values());
  const results: Record<string, LiveTrackingCheckResult> = {};

  for (let i = 0; i < queue.length; i++) {
    const target = queue[i];
    const res = await checkLiveShipmentStatus({
      trackingKey: target.trackingKey,
      carrierHint: target.carrierHint,
      bostaConfig,
      turboConfig
    });
    results[target.trackingKey.toUpperCase()] = res;
    if (onItemComplete) {
      onItemComplete(res, i + 1, queue.length);
    }
    // Small pacing delay to avoid rate-limiting carrier APIs
    if (i < queue.length - 1) {
      await new Promise(resolve => setTimeout(resolve, 180));
    }
  }

  return results;
}
