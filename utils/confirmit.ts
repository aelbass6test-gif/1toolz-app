import { Order, Settings } from '../types';
import { hasBostaShipmentBeenPickedUp, hasRealOrderWaybill } from './shippingStatus';

/**
 * Exact accepted governorates list from Confirm It Order API documentation (Section 3).
 * Capitalization doesn't matter to Confirm It, spelling MUST match this list.
 */
export const CONFIRMIT_ACCEPTED_PROVINCES = [
  'Cairo',
  'Giza',
  'Alexandria',
  '6th of October',
  'El Kalioubia',
  'Dakahlia',
  'Sharqia',
  'Gharbia',
  'Monufia',
  'Behira',
  'Kafr Alsheikh',
  'Damietta',
  'Port Said',
  'Ismailia',
  'Suez',
  'North Coast',
  'Matrouh',
  'Fayoum',
  'Bani Suif',
  'Menya',
  'Assuit',
  'Sohag',
  'Qena',
  'Luxor',
  'Aswan',
  'Red Sea',
  'New Valley',
  'North Sinai',
  'South Sinai',
] as const;

export type ConfirmItProvince = (typeof CONFIRMIT_ACCEPTED_PROVINCES)[number];

export const CONFIRM_IT_AUTO_SYNC_COOLDOWN_MS = 60_000;
const CONFIRM_IT_AUTO_SYNC_KEY_PREFIX = 'confirmit:auto-sync:last-attempt:v1:';
const CONFIRM_IT_AUTO_SYNC_LOCK_PREFIX = 'confirmit:auto-sync:lock:v1:';

export function normalizeConfirmItStatus(value: unknown): string {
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
  // Evaluate negation before the broad positive confirmation matcher below.
  if (
    /\b(?:not\s+(?:yet\s+)?confirmed|unconfirmed|pending|awaiting|no\s+confirmation|confirmation\s+pending)\b/.test(status) ||
    /بانتظار|قيد الانتظار|في الانتظار|مستني|معلق|غير مؤكد|لم.{0,12}(?:تاكيد|اكد|يؤكد|مؤكد)|لا.{0,12}(?:تاكيد|اكد|يؤكد|مؤكد)/.test(status)
  ) return 'pending';
  if (/unreachable|no[\s_-]?answer|لم يرد|لا يرد|مبيردش|ما\s*بيردش|ما\s*يردش|تعذر الوصول/.test(status)) return 'unreachable';
  if (/cancel|declin|reject|ملغ|الغاء|الغ|اتلغ|لغي|لغى|مرفوض|رفض/.test(status)) return 'cancelled';
  if (/confirm|مؤكد|تاكيد|اكد|اتاكد|موافق/.test(status)) return 'confirmed';
  return status;
}

const CONFIRMIT_TERMINAL_ORDER_STATUSES = new Set(["ملغي", "مؤرشف"]);

export function isConfirmItTerminalOrderStatus(status: unknown): boolean {
  return CONFIRMIT_TERMINAL_ORDER_STATUSES.has(String(status || ""));
}

export const CONFIRMIT_GENERIC_CANCEL_REASON = 'ألغى العميل الطلب عبر واتساب (Confirm It)';

export function isGenericConfirmItCancellationReason(reason: unknown): boolean {
  const cleaned = String(reason || '').trim();
  if (!cleaned) return true;
  if (cleaned === CONFIRMIT_GENERIC_CANCEL_REASON) return true;
  const normalized = cleaned
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
  return (
    normalized === 'الغى العميل الطلب عبر واتساب (confirm it)' ||
    normalized === 'الغي العميل الطلب عبر واتساب (confirm it)' ||
    normalized === 'الغاء الي عبر confirm it' ||
    normalized === 'cancelled' ||
    normalized === 'canceled' ||
    normalized === 'cancel' ||
    normalized === 'اتلغى' ||
    normalized === 'اتلغي' ||
    normalized === 'تم الالغاء' ||
    normalized === 'ملغي'
  );
}

const CONFIRMIT_LATE_CANCEL_REASON_WINDOW_MS = 20 * 60_000;

export function hasPendingConfirmItOrders(orders: unknown, now = Date.now()): boolean {
  if (!Array.isArray(orders)) return false;
  return orders.some((order: any) => {
    const sync = order?.confirmItSync;
    if (!sync) return false;
    const normalizedRemote = normalizeConfirmItStatus(sync.remoteStatus);
    if (normalizedRemote === 'pending') return true;
    // Keep polling briefly after a fresh cancellation if the customer hasn't submitted their WhatsApp reason yet.
    if (normalizedRemote === 'cancelled' && isGenericConfirmItCancellationReason(order?.cancellationReason || sync.cancellationReason)) {
      const tsRaw = sync.remoteUpdatedAt || order?.cancelledAt;
      if (tsRaw) {
        const ts = Date.parse(String(tsRaw));
        if (Number.isFinite(ts) && now - ts >= 0 && now - ts <= CONFIRMIT_LATE_CANCEL_REASON_WINDOW_MS) {
          return true;
        }
      }
    }
    if (!['sent', 'already_exists'].includes(String(sync.status || ''))) return false;
    return !['confirmed', 'cancelled', 'unreachable'].includes(normalizedRemote);
  });
}

export function canAutoSyncConfirmItStatuses(
  storeId: string,
  now = Date.now(),
  cooldownMs = CONFIRM_IT_AUTO_SYNC_COOLDOWN_MS,
): boolean {
  if (!storeId || typeof window === 'undefined') return false;
  try {
    const lastAttempt = Number(window.localStorage.getItem(`${CONFIRM_IT_AUTO_SYNC_KEY_PREFIX}${storeId}`));
    return !Number.isFinite(lastAttempt) || lastAttempt <= 0 || now - lastAttempt >= cooldownMs;
  } catch {
    return true;
  }
}

export function markConfirmItAutoSyncAttempt(storeId: string, now = Date.now()): void {
  if (!storeId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${CONFIRM_IT_AUTO_SYNC_KEY_PREFIX}${storeId}`, String(now));
  } catch {
    // Storage may be disabled; keep the sync request itself available.
  }
}

/** Run one status pull per store across tabs, using the browser's atomic lock when available. */
export async function withConfirmItAutoSyncLock(
  storeId: string,
  task: () => Promise<void>,
  options: { force?: boolean; cooldownMs?: number } = {},
  now = Date.now(),
): Promise<boolean> {
  if (!storeId || typeof window === 'undefined') return false;
  const cooldownMs = options.cooldownMs ?? CONFIRM_IT_AUTO_SYNC_COOLDOWN_MS;

  const run = async () => {
    if (!options.force && !canAutoSyncConfirmItStatuses(storeId, now, cooldownMs)) return false;
    markConfirmItAutoSyncAttempt(storeId, now);
    await task();
    return true;
  };

  const lockManager = window.navigator?.locks;
  if (lockManager?.request) {
    try {
      return await lockManager.request(
        `${CONFIRM_IT_AUTO_SYNC_LOCK_PREFIX}${storeId}`,
        { mode: 'exclusive', ifAvailable: true },
        (lock) => lock ? run() : false,
      );
    } catch {
      // Fall back for browsers that expose but do not implement Web Locks correctly.
    }
  }

  try {
    const lockKey = `${CONFIRM_IT_AUTO_SYNC_LOCK_PREFIX}${storeId}`;
    const currentLease = Number(window.localStorage.getItem(lockKey));
    if (Number.isFinite(currentLease) && currentLease > now) return false;
    const leaseUntil = now + 30_000;
    window.localStorage.setItem(lockKey, String(leaseUntil));
    if (Number(window.localStorage.getItem(lockKey)) !== leaseUntil) return false;
    try {
      return await run();
    } finally {
      if (Number(window.localStorage.getItem(lockKey)) === leaseUntil) window.localStorage.removeItem(lockKey);
    }
  } catch {
    // Keep status syncing usable if browser storage is disabled.
    return run();
  }
}

const PROVINCE_LOOKUP = new Map<string, ConfirmItProvince>();

const registerProvinceAliases = (canonical: ConfirmItProvince, aliases: string[]) => {
  const norm = (v: string) =>
    v
      .toLowerCase()
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[\u064B-\u065F]/g, '')
      .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  PROVINCE_LOOKUP.set(norm(canonical), canonical);
  for (const alias of aliases) {
    PROVINCE_LOOKUP.set(norm(alias), canonical);
  }
};

registerProvinceAliases('Cairo', [
  'cairo', 'eg-c', 'القاهره', 'القاهرة', 'قاهره', 'مدينة نصر', 'nasr city', 'المعادي', 'maadi',
  'مصر الجديده', 'heliopolis', 'التجمع', 'القاهره الجديده', 'new cairo', 'حلوان', 'helwan',
  'شبرا', 'الرحاب', 'مدينتي', 'الشروق', 'بدر', 'العبور الجديده', 'الزمالك', 'المقطم'
]);
registerProvinceAliases('Giza', [
  'giza', 'eg-gz', 'الجيزه', 'الجيزة', 'جيزه', 'الهرم', 'فيصل', 'الدقي', 'المهندسين',
  'امبابه', 'العجوزه', 'حدائق الاهرام', 'البدرشين', 'الحوامديه', 'العياط'
]);
registerProvinceAliases('6th of October', [
  '6th of october', '6th october', '6 october', 'october', '6 اكتوبر', 'السادس من اكتوبر',
  'اكتوبر', 'الشيخ زايد', 'sheikh zayed', 'zayed', 'حدائق اكتوبر'
]);
registerProvinceAliases('Alexandria', [
  'alexandria', 'alex', 'eg-alx', 'الاسكندريه', 'الإسكندرية', 'اسكندريه', 'برج العرب',
  'العجمي', 'سموحه', 'سيدي جابر', 'المنتزه'
]);
registerProvinceAliases('El Kalioubia', [
  'el kalioubia', 'kalioubia', 'qalyubia', 'qalyoubia', 'kalubia', 'eg-kb',
  'القليوبيه', 'القليوبية', 'قليوبيه', 'بنها', 'banha', 'شبرا الخيمه', 'قليوب', 'الخانكه', 'العبور'
]);
registerProvinceAliases('Dakahlia', [
  'dakahlia', 'el dakahlia', 'eg-dk', 'الدقهليه', 'الدقهلية', 'دقهليه',
  'المنصوره', 'mansoura', 'ميت غمر', 'السنبلاوين', 'طلخا', 'دكرنس', 'بلقاس'
]);
registerProvinceAliases('Sharqia', [
  'sharqia', 'sharkia', 'ash sharqia', 'el sharkia', 'eg-shr',
  'الشرقيه', 'الشرقية', 'شرقيه', 'الزقازيق', 'zagazig', 'العاشر من رمضان', '10th of ramadan',
  'بلبيس', 'منيا القمح', 'فاقوس', 'ابو كبير'
]);
registerProvinceAliases('Gharbia', [
  'gharbia', 'el gharbia', 'gharbiya', 'eg-gh', 'الغربيه', 'الغربية', 'غربيه',
  'طنطا', 'tanta', 'المحله الكبري', 'المحله', 'mahalla', 'كفر الزيات', 'زفتي'
]);
registerProvinceAliases('Monufia', [
  'monufia', 'menofia', 'menoufia', 'eg-mnf', 'المنوفيه', 'المنوفية', 'منوفيه',
  'شبين الكوم', 'السادات', 'sadat city', 'اشمون', 'منوف', 'قويسنا'
]);
registerProvinceAliases('Behira', [
  'behira', 'beheira', 'el behira', 'el beheira', 'eg-bh', 'البحيره', 'البحيرة', 'بحيره',
  'دمنهور', 'damanhour', 'كفر الدوار', 'ادكو', 'رشيد', 'كوم حماده', 'ايتاي البارود'
]);
registerProvinceAliases('Kafr Alsheikh', [
  'kafr alsheikh', 'kafr el sheikh', 'kafr el-sheikh', 'kafr elsheikh', 'eg-kfs',
  'كفر الشيخ', 'دسوق', 'فوه', 'سيدي سالم', 'الحامول', 'بيلا', 'بلطيم'
]);
registerProvinceAliases('Damietta', [
  'damietta', 'domyat', 'eg-dt', 'دمياط', 'دمياط الجديده', 'new damietta', 'رأس البر', 'فارسكور'
]);
registerProvinceAliases('Port Said', [
  'port said', 'portsaid', 'eg-pts', 'بورسعيد', 'بور سعيد', 'بورفؤاد'
]);
registerProvinceAliases('Ismailia', [
  'ismailia', 'ismailiya', 'eg-is', 'الاسماعيليه', 'الإسماعيلية', 'اسماعيليه', 'فايد', 'التل الكبير', 'القنطره'
]);
registerProvinceAliases('Suez', [
  'suez', 'eg-suz', 'السويس', 'سويس', 'العين السخنه', 'ain sokhna'
]);
registerProvinceAliases('North Coast', [
  'north coast', 'sahel', 'marina', 'الساحل الشمالي', 'الساحل', 'مارينا', 'العلمين', 'سيدي عبد الرحمن'
]);
registerProvinceAliases('Matrouh', [
  'matrouh', 'marsa matrouh', 'mersa matrouh', 'eg-mt', 'مطروح', 'مرسي مطروح', 'الحمام', 'الضبعه', 'سيوه'
]);
registerProvinceAliases('Fayoum', [
  'fayoum', 'faiyum', 'el fayoum', 'eg-fym', 'الفيوم', 'فيوم', 'سنورس', 'طاميه', 'ابشواي'
]);
registerProvinceAliases('Bani Suif', [
  'bani suif', 'beni suef', 'bani suef', 'beni suif', 'eg-bns', 'بني سويف', 'بنى سويف', 'الواسطي', 'ناصر', 'اهناسيا'
]);
registerProvinceAliases('Menya', [
  'menya', 'minya', 'el minya', 'el menya', 'eg-mn', 'المنيا', 'منيا', 'ملوي', 'سمالوط', 'بني مزار', 'مغاغه'
]);
registerProvinceAliases('Assuit', [
  'assuit', 'asyut', 'assiut', 'eg-ast', 'اسيوط', 'أسيوط', 'ديروط', 'منفلوط', 'القوصيه', 'ابنوب'
]);
registerProvinceAliases('Sohag', [
  'sohag', 'suhaj', 'eg-shg', 'سوهاج', 'جرجا', 'اخميم', 'طهطا', 'طما', 'البلينا'
]);
registerProvinceAliases('Qena', [
  'qena', 'qina', 'eg-kn', 'قنا', 'نجع حمادي', 'دشنا', 'قوص', 'فرشوط'
]);
registerProvinceAliases('Luxor', [
  'luxor', 'eg-lx', 'الاقصر', 'الأقصر', 'اقصر', 'اسنا', 'ارمنت'
]);
registerProvinceAliases('Aswan', [
  'aswan', 'eg-asn', 'اسوان', 'أسوان', 'كوم امبو', 'ادفو', 'دراو'
]);
registerProvinceAliases('Red Sea', [
  'red sea', 'hurghada', 'el gouna', 'eg-ba', 'البحر الاحمر', 'البحر الأحمر',
  'الغردقه', 'الجونه', 'سفاجا', 'القصير', 'مرسي علم', 'رأس غارب'
]);
registerProvinceAliases('New Valley', [
  'new valley', 'el wadi el gedid', 'eg-wad', 'الوادي الجديد', 'الوادى الجديد', 'الخارجه', 'الداخله', 'الفرافره'
]);
registerProvinceAliases('North Sinai', [
  'north sinai', 'eg-sin', 'شمال سيناء', 'العريش', 'arish', 'بئر العبد', 'رفح', 'الشيخ زويد'
]);
registerProvinceAliases('South Sinai', [
  'south sinai', 'eg-js', 'جنوب سيناء', 'شرم الشيخ', 'sharm el sheikh', 'دهب', 'dahab', 'نويبع', 'الطور', 'طابا'
]);

const normalizeForGovLookup = (raw: string): string =>
  String(raw || '')
    .toLowerCase()
    .replace(/محافظ[ةه]/g, ' ')
    .replace(/governorate/gi, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function mapGovernorateToConfirmItProvince(
  rawProvince?: string,
  ...fallbacks: Array<string | undefined>
): ConfirmItProvince | null {
  const candidates = [rawProvince, ...fallbacks].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0
  );

  for (const cand of candidates) {
    const cleaned = normalizeForGovLookup(cand);
    if (!cleaned) continue;

    // 1. Direct exact alias match
    const exact = PROVINCE_LOOKUP.get(cleaned);
    if (exact) return exact;

    // 2. Token / substring containment match (longest alias first for specificity like "6th of october" / "الشيخ زايد")
    const sortedEntries = Array.from(PROVINCE_LOOKUP.entries()).sort(
      (a, b) => b[0].length - a[0].length
    );
    for (const [alias, canonical] of sortedEntries) {
      if (alias.length >= 3 && (cleaned === alias || cleaned.includes(alias))) {
        return canonical;
      }
    }
  }

  return null;
}

/**
 * Normalizes Egyptian mobile numbers to 01XXXXXXXXX or +201XXXXXXXXX as required by Confirm It.
 */
export function normalizeConfirmItPhone(rawPhone?: string): string {
  if (!rawPhone) return '';
  // Convert Arabic/Eastern numerals to ASCII digits
  let phone = String(rawPhone)
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .trim();

  const hasPlus = phone.startsWith('+');
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';

  // 00201XXXXXXXXX -> +201XXXXXXXXX -> 01XXXXXXXXX
  if (digits.startsWith('00201') && digits.length >= 14) {
    return `0${digits.slice(4)}`;
  }
  if (digits.startsWith('201') && digits.length === 12) {
    return hasPlus ? `+${digits}` : `0${digits.slice(2)}`;
  }
  if (digits.startsWith('1') && digits.length === 10) {
    return `0${digits}`;
  }
  if (digits.startsWith('01') && digits.length === 11) {
    return digits;
  }
  return digits;
}

export interface ResolvedConfirmItTarget {
  valid: boolean;
  storeKey?: string;
  url?: string;
  maskedUrl?: string;
  error?: string;
}

const CONFIRMIT_HOSTS = new Set(['www.confirmit-eg.com', 'confirmit-eg.com']);
const SAFE_STORE_KEY_REGEX = /^[a-zA-Z0-9._-]{2,120}$/;

/**
 * Strictly validates and resolves either a bare Confirm It store ID or private brand URL.
 * Prevents SSRF by enforcing allowlisted Confirm It domain & path pattern.
 */
export function resolveConfirmItTarget(rawInput?: string): ResolvedConfirmItTarget {
  const input = String(rawInput || '').trim();
  if (!input) {
    return { valid: false, error: 'يرجى إدخال معرف المتجر أو الرابط السري الخاص بـ Confirm It.' };
  }

  // Case A: Bare Store ID (no URL/slashes)
  if (!input.includes('/') && !input.includes(':')) {
    if (!SAFE_STORE_KEY_REGEX.test(input)) {
      return {
        valid: false,
        error: 'معرّف متجر Confirm It غير صالح. يجب أن يحتوي على حروف وأرقام إنجليزية أو (-) أو (_) فقط.'
      };
    }
    return {
      valid: true,
      storeKey: input,
      url: `https://www.confirmit-eg.com/api/brands/${encodeURIComponent(input)}/orders/`,
      maskedUrl: 'https://www.confirmit-eg.com/api/brands/***/orders/'
    };
  }

  // Case B: Full Confirm It Endpoint URL
  try {
    const parsed = new URL(input.startsWith('http') ? input : `https://${input}`);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, error: 'بروتوكول الرابط غير مدعوم.' };
    }
    if (!CONFIRMIT_HOSTS.has(parsed.hostname.toLowerCase())) {
      return {
        valid: false,
        error: 'يُسمح فقط برابط Confirm It الرسمي (https://www.confirmit-eg.com/api/brands/.../orders/).'
      };
    }
    const match = parsed.pathname.match(/^\/api\/brands\/([a-zA-Z0-9._-]+)\/orders\/?$/i);
    if (!match || !match[1]) {
      return {
        valid: false,
        error: 'صيغة الرابط غير مكتملة. الصيغة الصحيحة: https://www.confirmit-eg.com/api/brands/YOUR-STORE-ID/orders/'
      };
    }
    const storeKey = decodeURIComponent(match[1]);
    if (!SAFE_STORE_KEY_REGEX.test(storeKey)) {
      return { valid: false, error: 'معرّف المتجر داخل الرابط غير صالح.' };
    }
    return {
      valid: true,
      storeKey,
      url: `https://www.confirmit-eg.com/api/brands/${encodeURIComponent(storeKey)}/orders/`,
      maskedUrl: 'https://www.confirmit-eg.com/api/brands/***/orders/'
    };
  } catch {
    return {
      valid: false,
      error: 'تعذر قراءة رابط Confirm It أو معرّف المتجر. تأكد من إدخاله بصيغة صحيحة.'
    };
  }
}

export function maskConfirmItTarget(rawInput?: string): string {
  const resolved = resolveConfirmItTarget(rawInput);
  if (resolved.valid && resolved.maskedUrl) return resolved.maskedUrl;
  return 'https://www.confirmit-eg.com/api/brands/***/orders/';
}

export function isConfirmItEnabled(settings?: Partial<Settings> | null): boolean {
  if (!settings) return false;
  const cfg = settings.confirmItConfig;
  if (cfg?.isActive) {
    const resolved = resolveConfirmItTarget(cfg.storeKey || cfg.endpointUrl);
    if (resolved.valid) return true;
  }
  const platCfg = (settings as any).platformConfigs?.confirmit;
  if (platCfg?.isActive) {
    const resolved = resolveConfirmItTarget(platCfg.apiKey || platCfg.shopUrl || platCfg.shopId);
    if (resolved.valid) return true;
  }
  const connectedPlatforms = settings.connectedPlatforms || [];
  if (
    connectedPlatforms.includes('confirmit') &&
    cfg?.isActive !== false &&
    platCfg?.isActive !== false &&
    Boolean(
      cfg?.storeKey?.trim() ||
      cfg?.endpointUrl?.trim() ||
      cfg?.sessionConnected ||
      cfg?.sessionConnectedEmail ||
      platCfg?.shopId === 'secured-on-server'
    )
  ) {
    return true;
  }
  return false;
}

export function isWhatsAppApiEnabled(settings?: Partial<Settings> | null): boolean {
  if (!settings) return false;
  const platWa = (settings as any).platformConfigs?.whatsapp;
  if (platWa?.isActive === false) return false;

  const wa = settings.whatsappConfig;
  const isDirectWebOnly = wa?.providerType === 'direct_web';
  const waHasApiCredentials =
    !isDirectWebOnly &&
    Boolean(
      (wa?.accessToken?.trim() && wa?.phoneNumberId?.trim()) ||
      (wa?.token?.trim() && wa?.instanceId?.trim())
    );
  if (wa?.isActive === true && waHasApiCredentials) {
    return true;
  }

  const metaWa = (settings as any).metaWhatsAppConfig;
  const metaHasCredentials = Boolean(metaWa?.accessToken?.trim() && metaWa?.phoneNumberId?.trim());
  if (metaWa?.isActive === true && metaHasCredentials) {
    return true;
  }

  const connectedPlatforms = settings.connectedPlatforms || [];
  if (
    connectedPlatforms.includes('whatsapp') &&
    platWa?.isActive !== false &&
    Boolean(
      (platWa?.apiKey?.trim() && platWa?.shopId?.trim()) ||
      metaHasCredentials ||
      waHasApiCredentials
    )
  ) {
    return true;
  }

  return false;
}

export function isAkkedProviderEnabled(settings?: Partial<Settings> | null): boolean {
  if (!settings) return false;
  const akkedInt = settings.akkedIntegration;
  const platAkked = (settings as any).platformConfigs?.akked;
  if (akkedInt?.isActive === false && platAkked?.isActive === false) return false;

  const connectedPlatforms = settings.connectedPlatforms || [];
  const hasExplicitKey = Boolean(
    String(akkedInt?.apiKey || platAkked?.apiKey || '').trim()
  );
  if (akkedInt?.isActive === true && hasExplicitKey) return true;
  if (
    connectedPlatforms.includes('akked') &&
    platAkked?.isActive !== false &&
    hasExplicitKey
  ) {
    return true;
  }
  return Boolean(
    akkedInt?.isActive !== false &&
      platAkked?.isActive !== false &&
      (settings.storeWebhooks || []).some(
        (webhook: any) =>
          webhook?.isActive !== false &&
          String(webhook?.url || '').toLowerCase().includes('akked.app')
      )
  );
}

export function getEnabledConfirmationProviders(
  settings?: Partial<Settings> | null
): Array<'Confirm It' | 'Akked' | 'WhatsApp API'> {
  if (!settings) return [];
  const enabled: Array<'Confirm It' | 'Akked' | 'WhatsApp API'> = [];
  if (isConfirmItEnabled(settings)) enabled.push('Confirm It');
  if (isAkkedProviderEnabled(settings)) enabled.push('Akked');
  if (isWhatsAppApiEnabled(settings)) enabled.push('WhatsApp API');
  return enabled;
}

export function getActiveConfirmationProvider(
  settings?: Partial<Settings> | null
): 'Confirm It' | 'Akked' | 'WhatsApp API' | null {
  return getEnabledConfirmationProviders(settings)[0] || null;
}

export interface ResolvedConfirmItWorkflowConfig {
  confirmedStatus: 'قيد_التنفيذ' | 'مؤكد' | 'keep';
  cancelledStatus: 'ملغي' | 'في_انتظار_المكالمة' | 'مؤجل' | 'keep';
  unreachableStatus: 'في_انتظار_المكالمة' | 'مؤجل' | 'keep';
  helpRequestedStatus: 'في_انتظار_المكالمة' | 'مؤجل' | 'keep';
  autoCreateBostaOnConfirm: boolean;
}

export function generateConfirmItSecretHex(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function timingSafeSecretEqual(aRaw: unknown, bRaw: unknown): boolean {
  const a = String(aRaw ?? '');
  const b = String(bRaw ?? '');
  if (!a || !b) return false;
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

/**
 * Strips private Confirm It secrets (storeKey, endpointUrl, sessionCookie, callbackSecret)
 * from unauthenticated / storefront endpoints such as domain resolution and quote lookup.
 */
export function redactConfirmItForStorefrontSettings<T extends Record<string, any> | null | undefined>(settings: T): T {
  if (!settings || typeof settings !== 'object') return settings;
  const clone: Record<string, any> = { ...settings };
  if (clone.confirmItConfig && typeof clone.confirmItConfig === 'object') {
    clone.confirmItConfig = {
      isActive: Boolean(clone.confirmItConfig.isActive)
    };
  }
  if (clone.platformConfigs && typeof clone.platformConfigs === 'object' && clone.platformConfigs.confirmit) {
    clone.platformConfigs = {
      ...clone.platformConfigs,
      confirmit: {
        appId: 'confirmit',
        isActive: Boolean(clone.platformConfigs.confirmit.isActive)
      }
    };
  }
  return clone as T;
}

/**
 * Strips the server-only Confirm It sessionCookie from authenticated dashboard GET responses
 * while exposing boolean/email status flags for the settings UI.
 */
export function redactConfirmItSessionCookieForClient<T extends Record<string, any> | null | undefined>(settings: T): T {
  if (!settings || typeof settings !== 'object') return settings;
  if (!settings.confirmItConfig || typeof settings.confirmItConfig !== 'object') return settings;
  const ci = settings.confirmItConfig;
  const hasCookie = Boolean(String(ci.sessionCookie || '').trim());
  const { sessionCookie: _omitted, __clearSessionCookie: _flag, ...safeCi } = ci;
  return {
    ...settings,
    confirmItConfig: {
      ...safeCi,
      sessionConnected: hasCookie || Boolean(ci.sessionConnected)
    }
  } as T;
}

/**
 * Preserves server-managed Confirm It secrets when the dashboard saves settings
 * after receiving redacted settings JSON.
 */
export function mergePreservedConfirmItSecrets(incomingSettings: any, existingSettings: any): any {
  if (!incomingSettings || typeof incomingSettings !== 'object') return incomingSettings;
  const incomingCi = incomingSettings.confirmItConfig;
  const existingCi = existingSettings?.confirmItConfig;
  if (!incomingCi && !existingCi) return incomingSettings;

  const clearCookieRequested = Boolean(incomingCi?.__clearSessionCookie);
  const nextCi: Record<string, any> = { ...(incomingCi || {}) };
  delete nextCi.__clearSessionCookie;
  delete nextCi.sessionConnected;

  if (!clearCookieRequested && !nextCi.sessionCookie && existingCi?.sessionCookie) {
    nextCi.sessionCookie = existingCi.sessionCookie;
    if (!nextCi.sessionConnectedEmail && existingCi.sessionConnectedEmail) {
      nextCi.sessionConnectedEmail = existingCi.sessionConnectedEmail;
    }
    if (!nextCi.sessionConnectedAt && existingCi.sessionConnectedAt) {
      nextCi.sessionConnectedAt = existingCi.sessionConnectedAt;
    }
  }
  if (!nextCi.callbackSecret && existingCi?.callbackSecret) {
    nextCi.callbackSecret = existingCi.callbackSecret;
  }

  return {
    ...incomingSettings,
    confirmItConfig: nextCi
  };
}

export function isConfirmItLoginOrRedirectResponse(res: Response, bodyText?: string): boolean {
  if ([301, 302, 303, 307, 308].includes(res.status)) return true;
  if (res.status === 401) return true;
  const location = (res.headers.get('location') || '').toLowerCase();
  if (location.includes('/login')) return true;
  if (res.url && res.url.toLowerCase().includes('/login')) return true;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) return true;
  if (typeof bodyText === 'string' && /^\s*(?:<!doctype\s+html|<html)/i.test(bodyText)) return true;
  return false;
}

export function extractCookiesFromResponse(res: Response, existing: Record<string, string> = {}): Record<string, string> {
  const jar: Record<string, string> = { ...existing };
  const headersAny = res.headers as any;
  let setCookieList: string[] = [];
  if (typeof headersAny.getSetCookie === 'function') {
    try {
      setCookieList = headersAny.getSetCookie() || [];
    } catch {
      setCookieList = [];
    }
  }
  if (setCookieList.length === 0 && typeof headersAny.getAll === 'function') {
    try {
      setCookieList = headersAny.getAll('set-cookie') || [];
    } catch {
      setCookieList = [];
    }
  }
  if (setCookieList.length === 0) {
    const rawHeader = res.headers.get('set-cookie');
    if (rawHeader) {
      setCookieList = rawHeader.split(/,(?=\s*[A-Za-z0-9_.-]+=)/);
    }
  }
  for (const line of setCookieList) {
    const pair = String(line || '').split(';')[0] || '';
    const eqIdx = pair.indexOf('=');
    if (eqIdx > 0) {
      const name = pair.slice(0, eqIdx).trim();
      const val = pair.slice(eqIdx + 1).trim();
      if (name && val) {
        jar[name] = val;
      }
    }
  }
  return jar;
}

export function serializeCookieHeader(jar: Record<string, string>): string {
  return Object.entries(jar)
    .filter(([k, v]) => Boolean(k && v))
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

export function extractDjangoCsrfToken(html: string): string {
  const matchA = html.match(/name=['"]csrfmiddlewaretoken['"][^>]*value=['"]([^'"]+)['"]/i);
  if (matchA?.[1]) return matchA[1].trim();
  const matchB = html.match(/value=['"]([^'"]+)['"][^>]*name=['"]csrfmiddlewaretoken['"]/i);
  if (matchB?.[1]) return matchB[1].trim();
  return '';
}

export async function signInConfirmItSession(params: {
  email: string;
  password: string;
  ordersEndpointUrl: string;
}): Promise<{
  ok: boolean;
  statusCode: number;
  sessionCookie?: string;
  ordersCount?: number;
  error?: string;
}> {
  const email = String(params.email || '').trim();
  const password = String(params.password || '');
  if (!email || !password) {
    return { ok: false, statusCode: 400, error: 'يرجى إدخال البريد الإلكتروني وكلمة المرور لحساب Confirm It.' };
  }

  const loginUrl = 'https://www.confirmit-eg.com/login/';
  const getController = new AbortController();
  const getTimer = setTimeout(() => getController.abort(), 12000);
  let loginPageRes: Response;
  let loginHtml = '';
  try {
    loginPageRes = await fetch(loginUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent': 'Mozilla/5.0'
      },
      signal: getController.signal
    });
    loginHtml = await loginPageRes.text();
  } catch (err: any) {
    return {
      ok: false,
      statusCode: err?.name === 'AbortError' ? 504 : 502,
      error: 'تعذر الوصول إلى صفحة تسجيل الدخول في Confirm It.'
    };
  } finally {
    clearTimeout(getTimer);
  }

  let cookieJar = extractCookiesFromResponse(loginPageRes);
  const csrfToken = extractDjangoCsrfToken(loginHtml) || cookieJar.csrftoken || '';
  if (!csrfToken) {
    return { ok: false, statusCode: 502, error: 'تعذر الحصول على رمز الحماية (CSRF) من Confirm It.' };
  }

  const formBody = new URLSearchParams({
    csrfmiddlewaretoken: csrfToken,
    username: email,
    password
  }).toString();

  const postController = new AbortController();
  const postTimer = setTimeout(() => postController.abort(), 12000);
  let postRes: Response;
  try {
    postRes = await fetch(loginUrl, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: serializeCookieHeader(cookieJar),
        Referer: loginUrl,
        Origin: 'https://www.confirmit-eg.com',
        Accept: 'text/html,application/xhtml+xml,application/json',
        'User-Agent': 'Mozilla/5.0'
      },
      body: formBody,
      signal: postController.signal
    });
  } catch (err: any) {
    return {
      ok: false,
      statusCode: err?.name === 'AbortError' ? 504 : 502,
      error: 'انتهت مهلة الاتصال أثناء تسجيل الدخول في Confirm It.'
    };
  } finally {
    clearTimeout(postTimer);
  }

  cookieJar = extractCookiesFromResponse(postRes, cookieJar);
  if (!cookieJar.sessionid) {
    return {
      ok: false,
      statusCode: 401,
      error: 'فشل تسجيل الدخول في Confirm It: البريد الإلكتروني أو كلمة المرور غير صحيحة.'
    };
  }

  const sessionCookie = serializeCookieHeader(cookieJar);

  // Verify the session can read the brand's orders endpoint as JSON
  const verifyController = new AbortController();
  const verifyTimer = setTimeout(() => verifyController.abort(), 12000);
  try {
    const verifyRes = await fetch(params.ordersEndpointUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: 'application/json',
        Cookie: sessionCookie
      },
      signal: verifyController.signal
    });
    const rawText = await verifyRes.text();
    if (isConfirmItLoginOrRedirectResponse(verifyRes, rawText)) {
      return {
        ok: false,
        statusCode: 401,
        error: 'لم يقبل Confirm It جلسة القراءة بعد تسجيل الدخول.'
      };
    }
    if (!verifyRes.ok) {
      return {
        ok: false,
        statusCode: verifyRes.status === 404 ? 400 : verifyRes.status,
        error:
          verifyRes.status === 404 || verifyRes.status === 403
            ? 'تم تسجيل الدخول لحساب Confirm It، لكن معرّف المتجر (Store ID) لا ينتمي لهذا الحساب أو غير موجود.'
            : `استجاب Confirm It بحالة HTTP ${verifyRes.status} عند فحص الطلبات.`
      };
    }
    let parsed: any = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        statusCode: 502,
        error: 'أعاد Confirm It استجابة غير صالحة بعد تسجيل الدخول.'
      };
    }
    const ordersCount = Array.isArray(parsed)
      ? parsed.length
      : typeof parsed?.count === 'number'
      ? parsed.count
      : Array.isArray(parsed?.results)
      ? parsed.results.length
      : Array.isArray(parsed?.orders)
      ? parsed.orders.length
      : 0;
    return {
      ok: true,
      statusCode: 200,
      sessionCookie,
      ordersCount
    };
  } catch (err: any) {
    return {
      ok: false,
      statusCode: err?.name === 'AbortError' ? 504 : 502,
      error: 'تم تسجيل الدخول، لكن تعذر التحقق من رابط الطلبات في Confirm It.'
    };
  } finally {
    clearTimeout(verifyTimer);
  }
}

export function resolveConfirmItConfigFromSettings(settings?: Partial<Settings> | null) {
  const cfg = settings?.confirmItConfig;
  const plat = (settings as any)?.platformConfigs?.confirmit;
  const rawTarget = cfg?.storeKey || cfg?.endpointUrl || plat?.apiKey || plat?.shopUrl || plat?.shopId || '';
  const resolved = resolveConfirmItTarget(rawTarget);
  const confirmedStatus: ResolvedConfirmItWorkflowConfig['confirmedStatus'] =
    cfg?.confirmedStatus === 'مؤكد' || cfg?.confirmedStatus === 'keep' || cfg?.confirmedStatus === 'قيد_التنفيذ'
      ? cfg.confirmedStatus
      : 'قيد_التنفيذ';
  const cancelledStatus: ResolvedConfirmItWorkflowConfig['cancelledStatus'] =
    cfg?.cancelledStatus === 'ملغي' ||
    cfg?.cancelledStatus === 'في_انتظار_المكالمة' ||
    cfg?.cancelledStatus === 'مؤجل' ||
    cfg?.cancelledStatus === 'keep'
      ? cfg.cancelledStatus
      : 'ملغي';
  const unreachableStatus: ResolvedConfirmItWorkflowConfig['unreachableStatus'] =
    cfg?.unreachableStatus === 'في_انتظار_المكالمة' ||
    cfg?.unreachableStatus === 'مؤجل' ||
    cfg?.unreachableStatus === 'keep'
      ? cfg.unreachableStatus
      : 'في_انتظار_المكالمة';
  const helpRequestedStatus: ResolvedConfirmItWorkflowConfig['helpRequestedStatus'] =
    cfg?.helpRequestedStatus === 'في_انتظار_المكالمة' ||
    cfg?.helpRequestedStatus === 'مؤجل' ||
    cfg?.helpRequestedStatus === 'keep'
      ? cfg.helpRequestedStatus
      : 'في_انتظار_المكالمة';

  return {
    isActive: Boolean(cfg?.isActive || (plat?.isActive && !cfg)),
    autoSendOnNewOrder: cfg?.autoSendOnNewOrder !== false,
    sendOnlinePaidOrders: Boolean(cfg?.sendOnlinePaidOrders),
    includeShippingLines: cfg?.includeShippingLines !== false,
    confirmedStatus,
    cancelledStatus,
    unreachableStatus,
    helpRequestedStatus,
    autoCreateBostaOnConfirm: cfg?.autoCreateBostaOnConfirm !== false,
    sessionCookie: typeof cfg?.sessionCookie === 'string' ? cfg.sessionCookie.trim() : '',
    sessionConnectedEmail: typeof cfg?.sessionConnectedEmail === 'string' ? cfg.sessionConnectedEmail.trim() : '',
    sessionConnectedAt: typeof cfg?.sessionConnectedAt === 'string' ? cfg.sessionConnectedAt.trim() : '',
    callbackSecret: typeof cfg?.callbackSecret === 'string' ? cfg.callbackSecret.trim() : '',
    resolved
  };
}

const CONFIRMIT_CARRIER_DISPATCHED_STATUSES = new Set([
  'تم_الارسال',
  'قيد_الشحن',
  'تم_توصيلها',
  'تم_التوصيل',
  'تم_التحصيل',
  'مدفوعة',
  'مرتجع',
  'مرتجع_جزئي',
  'فشل_التوصيل',
  'مرتجع_بعد_الاستلام',
  'تم_الاستبدال',
  'تمت_الاعادة_لشركة_الشحن'
]);

const CONFIRMIT_PRE_CONFIRM_STATUSES = new Set([
  'جاري_المراجعة',
  'في_انتظار_المكالمة',
  'مؤجل',
  'مجدول'
]);

export interface ConfirmItRemoteTransitionResult {
  changed: boolean;
  updatedOrder: Record<string, any>;
  confirmedIncrement: number;
  cancelledIncrement: number;
  unreachableIncrement: number;
  preservedCarrierIncrement: number;
  shouldAutoCreateBosta: boolean;
  shouldAutoCancelCarrier: boolean;
}

function normalizeConfirmItSignalText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/[ـ]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isTruthyConfirmItFlag(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (value === false || value === 0 || value === null || value === undefined) return false;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (!v || ['false', '0', 'no', 'off', 'null', 'undefined', 'none', 'n/a'].includes(v)) return false;
    return true;
  }
  return Boolean(value);
}

function readBoundedText(value: unknown, maxLen = 500): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number') {
    return String(value).replace(/\s+/g, ' ').trim().slice(0, maxLen);
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, any>;
    for (const key of ['reason', 'label', 'title', 'text', 'message', 'name', 'ar', 'en', 'description', 'value']) {
      if (typeof obj[key] === 'string' && obj[key].trim()) {
        return obj[key].replace(/\s+/g, ' ').trim().slice(0, maxLen);
      }
    }
  }
  return '';
}

export function extractConfirmItEventsArray(remote: any): any[] {
  if (!remote || typeof remote !== 'object') return [];
  const containers = [remote, remote.data, remote.order, remote.journey, remote.data?.journey].filter(
    (c) => c && typeof c === 'object'
  );
  const keys = [
    'events',
    'timeline',
    'logs',
    'history',
    'activities',
    'activity',
    'status_history',
    'whatsapp_events',
    'messages',
    'audit_logs',
    'updates',
    'notifications'
  ];
  const out: any[] = [];
  for (const container of containers) {
    for (const key of keys) {
      if (Array.isArray(container[key])) {
        out.push(...container[key]);
      }
    }
  }
  return out;
}

const HELP_SIGNAL_REGEX =
  /\b(?:help|support|assist|assistance|need\s+help|needs\s+help|requested\s+help|help\s+requested|customer\s+support|agent|human)\b|مساعد|طلب\s*مساعد|يحتاج\s*مساعد|دعم\s*فني|تواصل\s*مع\s*الدعم|خدمه\s*العملاء|استفسار/;

export interface ConfirmItHelpRequestInfo {
  helpRequested: boolean;
  helpRequestedAt?: string;
  helpMessage?: string;
}

export function extractConfirmItHelpRequest(remote: any, rawEvent = ''): ConfirmItHelpRequestInfo {
  if (!remote || typeof remote !== 'object') {
    const normEv = normalizeConfirmItSignalText(rawEvent);
    return { helpRequested: Boolean(normEv && HELP_SIGNAL_REGEX.test(normEv)) };
  }

  const containers = [remote, remote.data, remote.order].filter((c) => c && typeof c === 'object');
  const flagKeys = [
    'help_requested',
    'requested_help',
    'needs_help',
    'need_help',
    'help_needed',
    'customer_requested_help',
    'customer_needs_help',
    'customer_help',
    'support_requested',
    'requested_support',
    'needs_support',
    'need_support',
    'requires_support',
    'has_help_request',
    'has_support_request',
    'is_help_requested',
    'is_support_requested',
    'whatsapp_help_requested',
    'help_request',
    'support_request',
    'needs_attention',
    'attention_needed',
    'requires_attention',
    'escalated',
    'is_escalated',
    'asked_for_help',
    'help_clicked',
    'support_clicked'
  ];
  const timestampKeys = ['help_requested_at', 'support_requested_at', 'requested_help_at', 'help_at'];
  const textKeys = [
    'support',
    'help',
    'support_status',
    'support_state',
    'help_status',
    'help_state',
    'help_message',
    'support_message',
    'help_reason',
    'whatsapp_status',
    'last_event',
    'latest_event',
    'last_action',
    'customer_action',
    'last_message_type',
    'status_display',
    'sub_status',
    'event',
    'event_type',
    'type',
    'action'
  ];

  let helpRequested = false;
  let helpRequestedAt: string | undefined;
  let helpMessage: string | undefined;

  const normalizedStatus = normalizeConfirmItSignalText(remote.status || remote.data?.status || '');
  const normalizedRawEvent = normalizeConfirmItSignalText(rawEvent);
  if (HELP_SIGNAL_REGEX.test(normalizedStatus) || HELP_SIGNAL_REGEX.test(normalizedRawEvent)) {
    helpRequested = true;
  }

  for (const container of containers) {
    for (const key of flagKeys) {
      const val = container[key];
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        if (
          isTruthyConfirmItFlag(val.requested) ||
          isTruthyConfirmItFlag(val.active) ||
          isTruthyConfirmItFlag(val.needed) ||
          HELP_SIGNAL_REGEX.test(normalizeConfirmItSignalText(readBoundedText(val, 300)))
        ) {
          helpRequested = true;
        }
      } else if (isTruthyConfirmItFlag(val)) {
        helpRequested = true;
      }
    }
    for (const key of timestampKeys) {
      const ts = readBoundedText(container[key], 64);
      if (ts) {
        helpRequested = true;
        if (!helpRequestedAt) helpRequestedAt = ts;
      }
    }
    for (const key of textKeys) {
      const val = container[key];
      if ((key === 'help' || key === 'support') && typeof val === 'boolean') {
        if (val) helpRequested = true;
        continue;
      }
      if ((key === 'help' || key === 'support') && val && typeof val === 'object' && !Array.isArray(val)) {
        if (isTruthyConfirmItFlag(val.requested) || isTruthyConfirmItFlag(val.needed) || isTruthyConfirmItFlag(val.active)) {
          helpRequested = true;
        }
      }
      const rawText = readBoundedText(val, 300);
      if (!rawText) continue;
      if (key === 'help_message' || key === 'support_message' || key === 'help_reason') {
        helpRequested = true;
        if (!helpMessage) helpMessage = rawText;
      } else if (HELP_SIGNAL_REGEX.test(normalizeConfirmItSignalText(rawText))) {
        helpRequested = true;
        if (!helpMessage && !/^(help|support|help_requested|support_requested)$/i.test(rawText)) {
          helpMessage = rawText;
        }
      }
    }
    for (const arrKey of ['tags', 'flags', 'labels']) {
      const arr = container[arrKey];
      if (Array.isArray(arr)) {
        for (const entry of arr) {
          const entryText = readBoundedText(entry, 120);
          if (entryText && HELP_SIGNAL_REGEX.test(normalizeConfirmItSignalText(entryText))) {
            helpRequested = true;
            if (!helpMessage) helpMessage = entryText;
          }
        }
      }
    }
  }

  const events = extractConfirmItEventsArray(remote);
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (!ev || typeof ev !== 'object') {
      const s = readBoundedText(ev, 300);
      if (s && HELP_SIGNAL_REGEX.test(normalizeConfirmItSignalText(s))) {
        helpRequested = true;
        if (!helpMessage) helpMessage = s;
      }
      continue;
    }
    const evFields = [
      ev.type,
      ev.event,
      ev.event_type,
      ev.action,
      ev.kind,
      ev.code,
      ev.status,
      ev.title,
      ev.label,
      ev.name,
      ev.message,
      ev.description,
      ev.text,
      ev.body,
      ev.details
    ]
      .map((v) => readBoundedText(v, 300))
      .filter(Boolean);

    const matched = evFields.some((f) => HELP_SIGNAL_REGEX.test(normalizeConfirmItSignalText(f)));
    if (matched) {
      helpRequested = true;
      if (!helpRequestedAt) {
        helpRequestedAt =
          readBoundedText(ev.created_at || ev.timestamp || ev.at || ev.date || ev.time, 64) || undefined;
      }
      if (!helpMessage) {
        helpMessage =
          readBoundedText(ev.message || ev.description || ev.details || ev.title || ev.label || ev.text, 300) ||
          undefined;
      }
      break;
    }
  }

  return {
    helpRequested,
    ...(helpRequestedAt ? { helpRequestedAt } : {}),
    ...(helpMessage ? { helpMessage } : {})
  };
}

export function extractConfirmItCancellationReason(remote: any): string {
  if (!remote || typeof remote !== 'object') return '';
  const containers = [remote, remote.data, remote.order, remote.cancellation, remote.data?.cancellation].filter(
    (c) => c && typeof c === 'object'
  );
  const directKeys = [
    'cancellation_reason',
    'cancel_reason',
    'cancelled_reason',
    'canceled_reason',
    'cancellation_reason_display',
    'cancel_reason_display',
    'cancellation_reason_text',
    'cancel_reason_text',
    'cancellation_reason_ar',
    'cancel_reason_ar',
    'customer_cancellation_reason',
    'customer_cancel_reason',
    'whatsapp_cancel_reason',
    'cancellation_note',
    'cancel_note',
    'cancellation_comment',
    'cancel_comment',
    'cancellation_details',
    'cancel_details',
    'cancellation_message',
    'cancel_message',
    'decline_reason',
    'rejection_reason',
    'customer_reason',
    'reason_text',
    'reason_label',
    'reason',
    'cancel_feedback',
    'cancellation_feedback',
    'feedback',
    'customer_reply',
    'whatsapp_reply',
    'last_reply'
  ];

  for (const container of containers) {
    for (const key of directKeys) {
      const candidate = readBoundedText(container[key], 500);
      if (candidate && !isGenericConfirmItCancellationReason(candidate)) {
        return candidate;
      }
    }
  }

  if (normalizeConfirmItStatus(remote?.status || remote?.data?.status) === 'cancelled') {
    for (const container of containers) {
      for (const key of ['customer_note', 'customer_notes', 'customer_message', 'comment', 'reply']) {
        const candidate = readBoundedText(container[key], 500);
        if (candidate && !isGenericConfirmItCancellationReason(candidate)) {
          return candidate;
        }
      }
    }
  }

  // Fallback: inspect order timeline/events for customer cancellation reason entries
  const events = extractConfirmItEventsArray(remote);
  const cancelEventRegex = /cancel|declin|reject|reason|الغاء|سبب|اتلغ|ملغ|لغي|رفض/;
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (!ev || typeof ev !== 'object') continue;
    const header = normalizeConfirmItSignalText(
      [ev.type, ev.event, ev.event_type, ev.action, ev.title, ev.label, ev.status].filter(Boolean).join(' ')
    );
    const bodyText = readBoundedText(ev.message || ev.description || ev.details || ev.text || ev.body, 500);
    const isCancelOrReasonEvent =
      cancelEventRegex.test(header) || cancelEventRegex.test(normalizeConfirmItSignalText(bodyText));
    if (!isCancelOrReasonEvent) continue;

    for (const key of [
      'cancellation_reason',
      'cancel_reason',
      'reason',
      'note',
      'comment',
      'feedback',
      'details'
    ]) {
      const directEvVal =
        readBoundedText(ev[key], 500) ||
        readBoundedText(ev.metadata?.[key], 500) ||
        readBoundedText(ev.data?.[key], 500) ||
        readBoundedText(ev.payload?.[key], 500);
      if (directEvVal && !isGenericConfirmItCancellationReason(directEvVal)) {
        return directEvVal;
      }
    }

    if (bodyText) {
      const colonMatch = bodyText.match(/(?:سبب(?:\s+الإلغاء|\s+الالغاء)?|reason)\s*[:：\-—]\s*(.+)$/i);
      if (colonMatch?.[1]) {
        const extracted = colonMatch[1].trim().slice(0, 500);
        if (extracted && !isGenericConfirmItCancellationReason(extracted)) {
          return extracted;
        }
      }
    }
  }

  return '';
}

export interface ConfirmItDetailProbeState {
  mode: 'unknown' | 'dashboard_detail' | 'brand_order' | 'global_order' | 'unsupported';
  fetchedCount: number;
}

/**
 * Fetches Confirm It's authenticated dashboard orders list (`/api/dashboard/orders/`)
 * which includes `support_requested` and `cancellation_reason` fields omitted by `/api/brands/:key/orders/`.
 * Returns lookup maps by Confirm It numeric order ID and normalized external_id.
 */
export async function fetchConfirmItDashboardOrdersMap(params: {
  ordersEndpointUrl: string;
  sessionCookie?: string;
  maxPages?: number;
  fetchImpl?: typeof fetch;
}): Promise<{
  byId: Map<string, Record<string, any>>;
  byExternalId: Map<string, Record<string, any>>;
}> {
  const byId = new Map<string, Record<string, any>>();
  const byExternalId = new Map<string, Record<string, any>>();
  if (!params.sessionCookie) return { byId, byExternalId };

  let baseUrl: URL;
  try {
    baseUrl = new URL(params.ordersEndpointUrl);
  } catch {
    return { byId, byExternalId };
  }
  if (baseUrl.protocol !== 'https:' || !CONFIRMIT_HOSTS.has(baseUrl.hostname.toLowerCase())) {
    return { byId, byExternalId };
  }

  const doFetch = params.fetchImpl || fetch;
  const maxPages = params.maxPages ?? 10;
  let offset = 0;

  for (let page = 0; page < maxPages; page++) {
    const pageUrl = `${baseUrl.origin}/api/dashboard/orders/?offset=${offset}`;
    let parsedPageUrl: URL;
    try {
      parsedPageUrl = new URL(pageUrl);
    } catch {
      break;
    }
    if (parsedPageUrl.protocol !== 'https:' || !CONFIRMIT_HOSTS.has(parsedPageUrl.hostname.toLowerCase())) {
      break;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await doFetch(parsedPageUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'application/json',
          Cookie: params.sessionCookie
        },
        signal: controller.signal
      });
      const text = await res.text().catch(() => '');
      if (!res.ok || isConfirmItLoginOrRedirectResponse(res, text)) break;

      let parsed: any = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        break;
      }
      const rows: any[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.orders)
        ? parsed.orders
        : Array.isArray(parsed?.results)
        ? parsed.results
        : Array.isArray(parsed?.data)
        ? parsed.data
        : [];
      if (rows.length === 0) break;

      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        if (row.id !== undefined && row.id !== null) {
          byId.set(String(row.id), row);
        }
        const ext = String(row.external_id || row.order_number || row.number || '')
          .replace(/^#/, '')
          .trim();
        if (ext && !byExternalId.has(ext)) {
          byExternalId.set(ext, row);
        }
      }

      if (!parsed?.has_more) break;
      offset += rows.length;
    } catch {
      break;
    } finally {
      clearTimeout(timer);
    }
  }

  return { byId, byExternalId };
}

/**
 * Safely enriches a Confirm It list item from Confirm It's detail endpoint
 * (`/api/dashboard/orders/:id/detail/` first, then brand/global fallbacks)
 * when timeline/events, help status, or cancellation reason are absent in the list payload.
 * Enforces strict host allowlisting (www.confirmit-eg.com / confirmit-eg.com) and safe ID validation.
 */
export async function enrichConfirmItRemoteOrderDetail(params: {
  remote: Record<string, any>;
  ordersEndpointUrl: string;
  sessionCookie?: string;
  probeState: ConfirmItDetailProbeState;
  maxDetailsPerSync?: number;
  fetchImpl?: typeof fetch;
}): Promise<Record<string, any>> {
  const { remote, ordersEndpointUrl, sessionCookie, probeState } = params;
  const maxDetails = params.maxDetailsPerSync ?? 30;
  if (!remote || typeof remote !== 'object') return remote;
  if (probeState.mode === 'unsupported' || probeState.fetchedCount >= maxDetails) return remote;

  const rawId = remote.id ?? remote.order_id;
  const remoteId = rawId !== undefined && rawId !== null ? String(rawId).trim() : '';
  if (!remoteId || !/^[a-zA-Z0-9_-]{1,64}$/.test(remoteId)) return remote;

  let baseUrl: URL;
  try {
    baseUrl = new URL(ordersEndpointUrl);
  } catch {
    return remote;
  }
  if (baseUrl.protocol !== 'https:' || !CONFIRMIT_HOSTS.has(baseUrl.hostname.toLowerCase())) {
    return remote;
  }

  const normalizedBasePath = baseUrl.pathname.endsWith('/') ? baseUrl.pathname : `${baseUrl.pathname}/`;
  const dashboardDetailUrl = `${baseUrl.origin}/api/dashboard/orders/${encodeURIComponent(remoteId)}/detail/`;
  const brandOrderUrl = `${baseUrl.origin}${normalizedBasePath}${encodeURIComponent(remoteId)}/`;
  const globalOrderUrl = `${baseUrl.origin}/api/orders/${encodeURIComponent(remoteId)}/`;

  const candidateUrls: Array<{ mode: 'dashboard_detail' | 'brand_order' | 'global_order'; url: string }> =
    probeState.mode === 'dashboard_detail'
      ? [{ mode: 'dashboard_detail', url: dashboardDetailUrl }]
      : probeState.mode === 'brand_order'
      ? [{ mode: 'brand_order', url: brandOrderUrl }]
      : probeState.mode === 'global_order'
      ? [{ mode: 'global_order', url: globalOrderUrl }]
      : [
          { mode: 'dashboard_detail', url: dashboardDetailUrl },
          { mode: 'brand_order', url: brandOrderUrl },
          { mode: 'global_order', url: globalOrderUrl }
        ];

  const doFetch = params.fetchImpl || fetch;
  let sawUnsupportedStatus = false;

  for (const candidate of candidateUrls) {
    let parsedCandidate: URL;
    try {
      parsedCandidate = new URL(candidate.url);
    } catch {
      continue;
    }
    if (parsedCandidate.protocol !== 'https:' || !CONFIRMIT_HOSTS.has(parsedCandidate.hostname.toLowerCase())) {
      continue;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await doFetch(parsedCandidate.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'application/json',
          ...(sessionCookie ? { Cookie: sessionCookie } : {})
        },
        signal: controller.signal
      });
      const text = await res.text().catch(() => '');
      if (isConfirmItLoginOrRedirectResponse(res, text)) {
        probeState.mode = 'unsupported';
        return remote;
      }
      if (res.status === 404 || res.status === 405) {
        sawUnsupportedStatus = true;
        continue;
      }
      if (!res.ok) continue;

      let detail: any = null;
      try {
        detail = JSON.parse(text);
      } catch {
        continue;
      }
      if (!detail || typeof detail !== 'object' || Array.isArray(detail)) continue;

      const unwrapped =
        detail.order && typeof detail.order === 'object' && !Array.isArray(detail.order)
          ? { ...detail, ...detail.order }
          : detail.data && typeof detail.data === 'object' && !Array.isArray(detail.data)
          ? { ...detail, ...detail.data }
          : detail;

      probeState.mode = candidate.mode;
      probeState.fetchedCount += 1;
      return {
        ...remote,
        ...unwrapped,
        id: remote.id ?? unwrapped.id,
        responded_at: unwrapped.responded_at || detail.journey?.outcome?.at || remote.responded_at
      };
    } catch {
      // Non-fatal: fall back to list payload on network timeout/error.
    } finally {
      clearTimeout(timer);
    }
  }

  if (sawUnsupportedStatus && probeState.mode === 'unknown') {
    probeState.mode = 'unsupported';
  }
  return remote;
}

/**
 * Applies a Confirm It customer reply (confirmed / cancelled / unreachable / helpRequested)
 * to a store order using the same automation workflow as Meta WhatsApp API:
 * configurable target status, notes + internalNotes, auditLogs, confirmationLogs,
 * cancellation reason (including late-arriving WhatsApp reasons), optional auto-creation
 * of Bosta shipment on confirm, and auto-termination of un-picked-up carrier waybills on pre-pickup cancel.
 */
export function applyConfirmItRemoteState(
  currentOrder: Record<string, any>,
  remote: Record<string, any>,
  workflow: ResolvedConfirmItWorkflowConfig,
  nowIso: string,
  extRef: string,
  logSuffix: string | number = ''
): ConfirmItRemoteTransitionResult {
  const remoteStatus = normalizeConfirmItStatus(remote?.status);
  const helpInfo = extractConfirmItHelpRequest(remote);
  const remoteHelpRequested = helpInfo.helpRequested;
  const extractedCancelReason = extractConfirmItCancellationReason(remote);

  const hasCarrierWaybill = hasRealOrderWaybill(currentOrder);
  const currentStatusStr = String(currentOrder.status || '');
  const hasPickedUpByCarrier = hasCarrierWaybill && hasBostaShipmentBeenPickedUp(currentOrder);
  const alreadyWithCarrier =
    hasPickedUpByCarrier ||
    (CONFIRMIT_CARRIER_DISPATCHED_STATUSES.has(currentStatusStr) && !hasCarrierWaybill);
  const preserveLocalStatus = alreadyWithCarrier || isConfirmItTerminalOrderStatus(currentStatusStr);

  const prevSync = currentOrder.confirmItSync || {};
  const needsCancelledRepair =
    remoteStatus === 'cancelled' &&
    !preserveLocalStatus &&
    workflow.cancelledStatus !== 'keep' &&
    currentStatusStr !== workflow.cancelledStatus &&
    !currentOrder.cancelledAt &&
    !currentOrder.cancelledVia;

  const currentCancelReasonTrimmed = String(currentOrder.cancellationReason || '').trim();
  const prevSyncCancelReasonTrimmed = String(prevSync.cancellationReason || '').trim();
  const canUpdateCancelReason =
    Boolean(extractedCancelReason) &&
    (extractedCancelReason !== prevSyncCancelReasonTrimmed ||
      ((!currentCancelReasonTrimmed ||
        isGenericConfirmItCancellationReason(currentCancelReasonTrimmed) ||
        currentCancelReasonTrimmed === prevSyncCancelReasonTrimmed) &&
        extractedCancelReason !== currentCancelReasonTrimmed));

  const hasNewHelpMessage =
    remoteHelpRequested &&
    Boolean(helpInfo.helpMessage) &&
    helpInfo.helpMessage !== String(prevSync.helpMessage || '').trim();

  const remoteChanged =
    prevSync.remoteStatus !== remoteStatus ||
    Boolean(prevSync.helpRequested) !== remoteHelpRequested ||
    hasNewHelpMessage ||
    canUpdateCancelReason ||
    (remote?.id !== undefined && prevSync.confirmItOrderId !== remote?.id) ||
    needsCancelledRepair;

  if (!remoteChanged) {
    return {
      changed: false,
      updatedOrder: currentOrder,
      confirmedIncrement: 0,
      cancelledIncrement: 0,
      unreachableIncrement: 0,
      preservedCarrierIncrement: 0,
      shouldAutoCreateBosta: false,
      shouldAutoCancelCarrier: false
    };
  }

  const updatedOrder: Record<string, any> = { ...currentOrder };
  const existingLogs = Array.isArray(updatedOrder.confirmationLogs) ? [...updatedOrder.confirmationLogs] : [];
  const existingAuditLogs = Array.isArray(updatedOrder.auditLogs) ? [...updatedOrder.auditLogs] : [];
  const timeLabel = (() => {
    try {
      return new Date(nowIso).toLocaleTimeString('ar-EG');
    } catch {
      return nowIso;
    }
  })();

  const appendNote = (line: string) => {
    updatedOrder.internalNotes = updatedOrder.internalNotes ? `${updatedOrder.internalNotes}\n${line}` : line;
    updatedOrder.notes = updatedOrder.notes ? `${updatedOrder.notes}\n${line}` : line;
  };
  const pushAudit = (action: string, details: string) => {
    existingAuditLogs.push({
      id: `ci_audit_${Date.now()}_${logSuffix}_${existingAuditLogs.length}`,
      timestamp: nowIso,
      action,
      details,
      userEmail: 'Confirm It Bot'
    });
  };

  let confirmedIncrement = 0;
  let cancelledIncrement = 0;
  let unreachableIncrement = 0;
  let preservedCarrierIncrement = 0;
  let shouldAutoCreateBosta = false;
  let shouldAutoCancelCarrier = false;
  let cancelReasonLoggedInTransition = false;

  if (prevSync.remoteStatus !== remoteStatus || needsCancelledRepair) {
    if (remoteStatus === 'confirmed') {
      const preserveOnConfirm = preserveLocalStatus || (currentStatusStr === 'تم_الارسال' && hasCarrierWaybill);
      if (!preserveOnConfirm) {
        const targetStatus = workflow.confirmedStatus === 'keep' ? currentStatusStr : workflow.confirmedStatus;
        if (targetStatus && updatedOrder.status !== targetStatus) {
          updatedOrder.status = targetStatus;
        }
        updatedOrder.confirmedAt = remote?.responded_at || nowIso;
        updatedOrder.confirmedVia = 'Confirm It';
        appendNote(`[Confirm It] تم تأكيد الطلب تلقائياً بواسطة العميل عبر واتساب (${timeLabel}) -> الحالة: ${updatedOrder.status}`);
        pushAudit(
          'تأكيد تلقائي عبر Confirm It',
          `أكد العميل الطلب عبر واتساب Confirm It -> تحولت الحالة إلى: ${updatedOrder.status}`
        );
        existingLogs.push({
          id: `ci_sync_${Date.now()}_${logSuffix}`,
          timestamp: remote?.responded_at || nowIso,
          action: 'confirmed',
          note: `تأكيد آلي عبر Confirm It (${updatedOrder.status})`,
          performedBy: 'Confirm It'
        });
        confirmedIncrement = 1;
        if (workflow.autoCreateBostaOnConfirm && !hasCarrierWaybill) {
          shouldAutoCreateBosta = true;
        }
      } else if (alreadyWithCarrier || (currentStatusStr === 'تم_الارسال' && hasCarrierWaybill)) {
        preservedCarrierIncrement = 1;
        appendNote(`[Confirm It] أكد العميل الطلب عبر Confirm It (تم الإبقاء على حالة الشحن الحالية: ${currentStatusStr})`);
        pushAudit('رد Confirm It', `أكد العميل الطلب عبر Confirm It مع الإبقاء على حالة الشحن الحالية (${currentStatusStr})`);
      }
    } else if (remoteStatus === 'cancelled') {
      const cancelReason = extractedCancelReason;
      const effectiveReason = cancelReason || CONFIRMIT_GENERIC_CANCEL_REASON;

      if (!preserveLocalStatus) {
        const targetStatus = workflow.cancelledStatus === 'keep' ? currentStatusStr : workflow.cancelledStatus;
        if (targetStatus && updatedOrder.status !== targetStatus) {
          updatedOrder.status = targetStatus;
        }
        if (updatedOrder.status === 'ملغي') {
          if (hasCarrierWaybill) {
            shouldAutoCancelCarrier = true;
          } else {
            updatedOrder.shippingAndInsuranceDeducted = false;
            updatedOrder.inspectionFeeDeducted = false;
            updatedOrder.returnFeeDeducted = false;
            if (
              (updatedOrder.shippingBillingMode === 'shipping_points' || updatedOrder.payWithBostaPoints) &&
              Number(updatedOrder.shippingPointsDeducted || 0) > 0 &&
              !updatedOrder.shippingPointsRefundedAt
            ) {
              updatedOrder.shippingPointsRefundedAt = nowIso;
            }
          }
        }
        updatedOrder.cancelledAt = remote?.responded_at || nowIso;
        updatedOrder.cancelledVia = 'Confirm It';
        if (
          cancelReason &&
          (!currentCancelReasonTrimmed ||
            isGenericConfirmItCancellationReason(currentCancelReasonTrimmed) ||
            currentCancelReasonTrimmed === prevSyncCancelReasonTrimmed)
        ) {
          updatedOrder.cancellationReason = cancelReason;
        } else {
          updatedOrder.cancellationReason = updatedOrder.cancellationReason || effectiveReason;
        }
        appendNote(`[Confirm It] تم إلغاء الطلب تلقائياً بواسطة العميل عبر واتساب (${timeLabel})${cancelReason ? ` — السبب: ${cancelReason}` : ''}`);
        pushAudit(
          'إلغاء تلقائي عبر Confirm It',
          `ألغى العميل الطلب عبر واتساب Confirm It -> تحولت الحالة إلى: ${updatedOrder.status}${cancelReason ? ` (${cancelReason})` : ''}`
        );
        existingLogs.push({
          id: `ci_sync_${Date.now()}_${logSuffix}`,
          timestamp: remote?.responded_at || nowIso,
          action: 'cancelled',
          note: cancelReason ? `إلغاء آلي عبر Confirm It: ${cancelReason}` : 'إلغاء آلي عبر Confirm It',
          performedBy: 'Confirm It'
        });
        cancelledIncrement = 1;
        if (cancelReason) cancelReasonLoggedInTransition = true;
      } else if (alreadyWithCarrier) {
        if (cancelReason && (!currentCancelReasonTrimmed || isGenericConfirmItCancellationReason(currentCancelReasonTrimmed))) {
          updatedOrder.cancellationReason = cancelReason;
        }
        appendNote(`[Confirm It] ألغى العميل الطلب عبر Confirm It (تم الإبقاء على حالة الشحن الحالية: ${currentStatusStr})${cancelReason ? ` — السبب: ${cancelReason}` : ''}`);
        pushAudit(
          'رد Confirm It (إلغاء بعد الشحن)',
          `ألغى العميل الطلب عبر Confirm It مع الإبقاء على حالة الشحن الحالية (${currentStatusStr})${cancelReason ? ` — السبب: ${cancelReason}` : ''}`
        );
        existingLogs.push({
          id: `ci_sync_${Date.now()}_${logSuffix}`,
          timestamp: remote?.responded_at || nowIso,
          action: 'cancelled',
          note: cancelReason ? `ألغى العميل الطلب عبر Confirm It بعد الشحن: ${cancelReason}` : 'ألغى العميل الطلب عبر Confirm It بعد الشحن',
          performedBy: 'Confirm It'
        });
        cancelledIncrement = 1;
        preservedCarrierIncrement = 1;
        if (cancelReason) cancelReasonLoggedInTransition = true;
      }
    } else if (remoteStatus === 'unreachable') {
      if (!preserveLocalStatus && CONFIRMIT_PRE_CONFIRM_STATUSES.has(currentStatusStr)) {
        const targetStatus = workflow.unreachableStatus === 'keep' ? currentStatusStr : workflow.unreachableStatus;
        if (targetStatus && updatedOrder.status !== targetStatus) {
          updatedOrder.status = targetStatus;
        }
        appendNote(`[Confirm It] لم يرد العميل على رسائل ومكالمات Confirm It (${timeLabel})`);
        pushAudit(
          'عدم رد العميل (Confirm It)',
          `لم يرد العميل عبر Confirm It -> الحالة: ${updatedOrder.status}`
        );
        existingLogs.push({
          id: `ci_sync_${Date.now()}_${logSuffix}`,
          timestamp: nowIso,
          action: 'unreachable',
          note: 'لم يرد العميل عبر Confirm It',
          performedBy: 'Confirm It'
        });
        unreachableIncrement = 1;
      }
    }
  }

  // Capture late-arriving customer cancellation reason sent on WhatsApp after the initial cancel action
  if (canUpdateCancelReason && extractedCancelReason && !cancelReasonLoggedInTransition) {
    if (
      !currentCancelReasonTrimmed ||
      isGenericConfirmItCancellationReason(currentCancelReasonTrimmed) ||
      currentCancelReasonTrimmed === prevSyncCancelReasonTrimmed
    ) {
      updatedOrder.cancellationReason = extractedCancelReason;
    }
    appendNote(`[Confirm It] سبب إلغاء العميل عبر واتساب (${timeLabel}): ${extractedCancelReason}`);
    pushAudit(
      'سبب إلغاء العميل (Confirm It)',
      `أدخل العميل سبب الإلغاء عبر واتساب Confirm It: ${extractedCancelReason}`
    );
    existingLogs.push({
      id: `ci_sync_reason_${Date.now()}_${logSuffix}`,
      timestamp: remote?.responded_at || nowIso,
      action: 'cancelled',
      note: `سبب الإلغاء عبر Confirm It: ${extractedCancelReason}`,
      performedBy: 'Confirm It'
    });
  }

  if (remoteHelpRequested && !prevSync.helpRequested) {
    if (!preserveLocalStatus && workflow.helpRequestedStatus !== 'keep') {
      updatedOrder.status = workflow.helpRequestedStatus;
    }
    const helpDetailSuffix = helpInfo.helpMessage ? ` — ${helpInfo.helpMessage}` : '';
    appendNote(`[Confirm It] طلب العميل المساعدة / تعديل البيانات عبر واتساب (${timeLabel})${helpDetailSuffix}`);
    pushAudit(
      'طلب مساعدة عبر Confirm It',
      `ضغط العميل طلب الدعم/المساعدة عبر Confirm It -> الحالة: ${updatedOrder.status}${helpDetailSuffix}`
    );
    existingLogs.push({
      id: `ci_sync_sup_${Date.now()}_${logSuffix}`,
      timestamp: helpInfo.helpRequestedAt || nowIso,
      action: 'support_requested',
      note: helpInfo.helpMessage
        ? `طلب العميل مساعدة عبر Confirm It: ${helpInfo.helpMessage}`
        : 'طلب العميل مساعدة / تواصل مع الدعم عبر Confirm It',
      performedBy: 'Confirm It'
    });
  }

  const nextHelpRequested = remoteHelpRequested || Boolean(prevSync.helpRequested);
  const nextHelpRequestedAt = helpInfo.helpRequestedAt || prevSync.helpRequestedAt || (nextHelpRequested ? nowIso : undefined);
  const nextHelpMessage = helpInfo.helpMessage || prevSync.helpMessage;
  const nextSyncCancelReason = extractedCancelReason || prevSync.cancellationReason;

  updatedOrder.confirmationLogs = existingLogs;
  updatedOrder.auditLogs = existingAuditLogs;
  updatedOrder.confirmItSync = {
    status: prevSync.status || 'sent',
    sentAt: prevSync.sentAt || remote?.created_at || nowIso,
    orderNumberSent: prevSync.orderNumberSent || extRef,
    statusCode: prevSync.statusCode || 201,
    remoteStatus: remoteStatus || prevSync.remoteStatus || 'pending',
    remoteUpdatedAt: remote?.responded_at || nowIso,
    confirmItOrderId: typeof remote?.id === 'number' ? remote.id : prevSync.confirmItOrderId,
    helpRequested: nextHelpRequested,
    ...(nextHelpRequestedAt ? { helpRequestedAt: nextHelpRequestedAt } : {}),
    ...(nextHelpMessage ? { helpMessage: nextHelpMessage } : {}),
    ...(nextSyncCancelReason ? { cancellationReason: nextSyncCancelReason } : {})
  };
  updatedOrder.updatedAt = nowIso;

  return {
    changed: true,
    updatedOrder,
    confirmedIncrement,
    cancelledIncrement,
    unreachableIncrement,
    preservedCarrierIncrement,
    shouldAutoCreateBosta,
    shouldAutoCancelCarrier
  };
}

export function isOrderPaidOnlineForConfirmIt(order: Partial<Order>): boolean {
  const method = String(order.paymentMethod || '').toLowerCase();
  const explicitlyCod =
    method.includes('cod') ||
    method.includes('cash') ||
    method.includes('عند الاستلام') ||
    method.includes('كاش') ||
    method.includes('نقد');
  if (explicitlyCod) return false;

  const explicitlyOnline =
    method.includes('visa') ||
    method.includes('mastercard') ||
    method.includes('card') ||
    method.includes('paymob') ||
    method.includes('fawry') ||
    method.includes('instapay') ||
    method.includes('vodafone') ||
    method.includes('wallet') ||
    method.includes('moneyhash') ||
    method.includes('online') ||
    method.includes('أونلاين') ||
    method.includes('فيزا') ||
    method.includes('بطاق') ||
    method.includes('محفظ') ||
    method.includes('انستا') ||
    method.includes('إنستا') ||
    method.includes('فودافون') ||
    method.includes('فوري');

  if (explicitlyOnline) return true;
  if (order.paymentStatus === 'مدفوع' && !explicitlyCod && Boolean(method.trim())) {
    return true;
  }
  return false;
}

export interface ConfirmItBuildResult {
  ok: boolean;
  payload?: Record<string, any>;
  error?: string;
  provinceResolved?: ConfirmItProvince;
}

/**
 * Formats an internal store order into Confirm It's exact Order API payload schema.
 */
export function buildConfirmItOrderPayload(
  order: Partial<Order>,
  options?: { includeShippingLines?: boolean }
): ConfirmItBuildResult {
  const rawOrderNumber = String(order.orderNumber || order.id || '')
    .replace(/^#/, '')
    .trim();

  if (!rawOrderNumber) {
    return { ok: false, error: 'رقم الطلب (order_number) مفقود.' };
  }

  const phone = normalizeConfirmItPhone(order.customerPhone);
  if (!phone || !/^(\+?20)?0?1[0125]\d{8}$/.test(phone)) {
    return {
      ok: false,
      error: `رقم هاتف العميل (${order.customerPhone || 'فارغ'}) غير صالح لإرسال تأكيد مصري (01XXXXXXXXX).`
    };
  }

  const province = mapGovernorateToConfirmItProvince(
    order.governorate || order.shippingArea,
    order.city,
    order.customerCity,
    order.customerAddress
  );

  if (!province) {
    return {
      ok: false,
      error: `تعذر مطابقة المحافظة "${order.governorate || order.shippingArea || 'غير محدد'}" مع قائمة المحافظات المعتمدة لدى Confirm It.`
    };
  }

  const isPaidOnline = isOrderPaidOnlineForConfirmIt(order);
  const shippingFee = Math.max(0, Number(order.shippingFee) || 0);
  const computedTotal =
    order.totalAmountOverride !== undefined && order.totalAmountOverride !== null
      ? Number(order.totalAmountOverride)
      : order.totalPrice !== undefined && order.totalPrice !== null
      ? Number(order.totalPrice)
      : (Number(order.productPrice) || 0) +
        shippingFee +
        (Number((order as any).tax) || 0) -
        (Number(order.discount) || 0);
  const safeTotal = Math.max(0, Number.isFinite(computedTotal) ? computedTotal : 0);

  const rawItems = Array.isArray(order.items) ? order.items : [];
  const lineItems =
    rawItems.length > 0
      ? rawItems.map((item) => {
          const entry: Record<string, any> = {
            name: String(item.name || (item as any).productName || order.productName || 'منتج').trim(),
            quantity: Math.max(1, Math.round(Number(item.quantity) || 1)),
            price: Math.max(0, Number(item.price) || 0).toFixed(2),
          };
          if ((item as any).sku) {
            entry.sku = String((item as any).sku).trim();
          }
          const variantTitle =
            (item as any).variantTitle ||
            (item as any).variantName ||
            (item as any).variant ||
            '';
          if (variantTitle) {
            entry.variant_title = String(variantTitle).trim();
          }
          return entry;
        })
      : [
          {
            name: String(order.productName || 'طلب من المتجر').trim(),
            quantity: Math.max(1, Math.round(Number(order.shipmentQuantity) || 1)),
            price: Math.max(0, Number(order.productPrice) || safeTotal).toFixed(2),
          },
        ];

  const fullName = String(order.customerName || 'عميل').trim();
  const nameParts = fullName.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] || 'عميل';
  // Do not invent a hyphen for customers who provided a single-word name.
  // Confirm It receives an empty last_name instead of displaying "Name -".
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';

  const address1 =
    String(order.customerAddress || '').trim() ||
    String(order.city || order.customerCity || '').trim() ||
    province;

  const address2Parts = [
    order.buildingNumber ? `عمارة ${order.buildingNumber}` : '',
    order.floorNumber ? `دور ${order.floorNumber}` : '',
    order.apartmentNumber ? `شقة ${order.apartmentNumber}` : '',
  ].filter(Boolean);

  const cityArea = String(order.city || order.customerCity || '').trim();

  const shippingAddress: Record<string, any> = {
    first_name: firstName,
    last_name: lastName,
    phone,
    address1,
    province,
    country: 'EG',
  };

  if (address2Parts.length > 0) {
    shippingAddress.address2 = address2Parts.join(' - ');
  }
  if (cityArea && cityArea.toLowerCase() !== province.toLowerCase()) {
    shippingAddress.city = cityArea;
  }

  const customerObj: Record<string, any> = {};
  if (order.customerEmail && String(order.customerEmail).trim()) {
    customerObj.email = String(order.customerEmail).trim();
  }

  const payload: Record<string, any> = {
    order_number: rawOrderNumber,
    gateway: isPaidOnline ? String(order.paymentMethod || 'online').trim() : 'cash on delivery',
    financial_status: isPaidOnline ? 'paid' : 'pending',
    total_price: safeTotal.toFixed(2),
    customer: customerObj,
    line_items: lineItems,
    shipping_address: shippingAddress,
  };

  if (options?.includeShippingLines !== false) {
    payload.shipping_lines = [{ price: shippingFee.toFixed(2) }];
  }

  return { ok: true, payload, provinceResolved: province };
}

export type OrderConfirmationResolutionStatus =
  | 'confirmed'
  | 'cancelled'
  | 'help_requested'
  | 'waiting'
  | 'unreachable'
  | 'pending';

export interface ResolvedOrderConfirmationState {
  status: OrderConfirmationResolutionStatus;
  provider: string | null;
  label: string;
  sublabel: string | null;
  isConfirmed: boolean;
  isCancelled: boolean;
  helpRequested: boolean;
  helpMessage: string | null;
  cancellationReason: string | null;
  hasCustomCancelReason: boolean;
  automatedSendsCount: number;
}

const CONFIRMED_PROGRESSION_STATUSES = new Set([
  'مؤكد',
  'تم_الارسال',
  'قيد_الشحن',
  'تم_توصيلها',
  'تم_التوصيل',
  'تم_التحصيل',
  'مدفوعة',
]);

function normalizeAkkedStatusInline(raw?: string | null): 'confirmed' | 'cancelled' | 'pending' | '' {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'confirmed' || s === 'approved' || s === 'accepted' || s.includes('confirm')) return 'confirmed';
  if (s === 'cancelled' || s === 'canceled' || s === 'rejected' || s.includes('cancel')) return 'cancelled';
  return 'pending';
}

function isExplicitConfirmationAuditEntry(actionRaw?: string | null, detailsRaw?: string | null): boolean {
  const act = String(actionRaw || '').trim();
  const det = String(detailsRaw || '').trim();
  const combined = `${act} ${det}`;
  const lower = combined.toLowerCase();

  // Exclude sends, cancellations, help requests, failures, and pending notices
  if (
    act.includes('إرسال') ||
    act.includes('ارسال') ||
    act.includes('إلغاء') ||
    act.includes('الغاء') ||
    act.includes('ملغي') ||
    act.includes('طلب مساعدة') ||
    act.includes('لم يرد') ||
    act.includes('تعذر') ||
    act.includes('فشل') ||
    act.includes('بانتظار') ||
    lower.includes('cancel') ||
    lower.includes('help') ||
    lower.includes('support')
  ) {
    return false;
  }

  return (
    act.includes('تأكيد تلقائي') ||
    act.includes('تأكيد الطلب') ||
    act.includes('تم التأكيد') ||
    act.includes('تم تأكيد') ||
    det.includes('قام العميل بتأكيد') ||
    det.includes('تأكيد الطلب تلقائياً') ||
    lower.includes('confirmed by customer')
  );
}

/**
 * Single source of truth for resolving an order's customer-confirmation milestone state
 * across OrderDetailsModal, 360° Operations Dossier, and Audit Trails.
 */
export function resolveOrderConfirmationState(
  order?: Partial<Order> | null,
  effectiveWaybillNumber?: string | null
): ResolvedOrderConfirmationState {
  if (!order) {
    return {
      status: 'pending',
      provider: null,
      label: 'بانتظار المراجعة والتأكيد',
      sublabel: null,
      isConfirmed: false,
      isCancelled: false,
      helpRequested: false,
      helpMessage: null,
      cancellationReason: null,
      hasCustomCancelReason: false,
      automatedSendsCount: 0,
    };
  }

  const confirmItRemote = normalizeConfirmItStatus(order.confirmItSync?.remoteStatus);
  const akkedRemote = normalizeAkkedStatusInline(order.akkedSync?.remoteStatus);
  const helpRequested = Boolean(order.confirmItSync?.helpRequested);
  const helpMessage = String(order.confirmItSync?.helpMessage || '').trim() || null;
  const cancellationReason =
    String(order.cancellationReason || order.confirmItSync?.cancellationReason || '').trim() || null;
  const hasCustomCancelReason = Boolean(
    cancellationReason && !isGenericConfirmItCancellationReason(cancellationReason)
  );

  const waybill = String(
    effectiveWaybillNumber ||
      order.bostaTrackingNumber ||
      order.waybillNumber ||
      order.turboTrackingNumber ||
      ''
  ).trim();

  const confirmItSent = Boolean(
    order.confirmItSync?.sentAt ||
      ['sent', 'already_exists'].includes(String(order.confirmItSync?.status || ''))
  );
  const akkedSent = Boolean(
    order.akkedSync?.sentAt || order.akkedSync?.status === 'sent'
  );
  const automatedSendsCount = (confirmItSent ? 1 : 0) + (akkedSent ? 1 : 0);

  const isStatusConfirmedProgression = CONFIRMED_PROGRESSION_STATUSES.has(String(order.status || ''));
  const confirmedViaRaw = String((order as any).confirmedVia || '').trim();
  const cancelledViaRaw = String((order as any).cancelledVia || '').trim();

  // Check if order is actively confirmed/shipped (overrides stale remote cancel if admin manually re-confirmed)
  const isOverriddenActiveConfirmed =
    order.status !== 'ملغي' && (isStatusConfirmedProgression || Boolean(waybill));

  // 1. Cancelled state takes precedence whenever order is cancelled or remote-cancelled without active re-confirmation
  if (
    !isOverriddenActiveConfirmed &&
    (order.status === 'ملغي' || confirmItRemote === 'cancelled' || akkedRemote === 'cancelled')
  ) {
    const provider =
      confirmItRemote === 'cancelled' || cancelledViaRaw.toLowerCase().includes('confirm')
        ? 'Confirm It'
        : akkedRemote === 'cancelled' ||
          cancelledViaRaw.toLowerCase().includes('akked') ||
          cancelledViaRaw.includes('أكد')
        ? 'أكد (Akked)'
        : cancelledViaRaw || null;

    const label = provider ? `✕ ملغي عبر ${provider}` : '✕ تم إلغاء الطلب';

    let sublabel: string | null = null;
    if (helpRequested && hasCustomCancelReason && cancellationReason) {
      sublabel = `طلب مساعدة ثم ألغى — ${cancellationReason}`;
    } else if (helpRequested) {
      sublabel = 'طلب مساعدة على واتساب ثم ألغى';
    } else if (hasCustomCancelReason && cancellationReason) {
      sublabel = `السبب: ${cancellationReason}`;
    } else if (confirmItSent && provider === 'Confirm It') {
      sublabel = 'تم إرسال رسالة التأكيد وألغى العميل';
    }

    return {
      status: 'cancelled',
      provider,
      label,
      sublabel,
      isConfirmed: false,
      isCancelled: true,
      helpRequested,
      helpMessage,
      cancellationReason,
      hasCustomCancelReason,
      automatedSendsCount,
    };
  }

  // 2. Confirmed state — ONLY when genuinely confirmed, NEVER from "Confirm It" substring in send/cancel logs
  const confirmAuditEntry = (order.auditLogs || []).find((l) =>
    isExplicitConfirmationAuditEntry(l.action, l.details)
  );
  const isConfirmed = Boolean(
    confirmItRemote === 'confirmed' ||
      akkedRemote === 'confirmed' ||
      order.confirmedAt ||
      confirmedViaRaw ||
      waybill ||
      isStatusConfirmedProgression ||
      confirmAuditEntry
  );

  if (isConfirmed) {
    const confirmAuditText = confirmAuditEntry
      ? `${confirmAuditEntry.action || ''} ${confirmAuditEntry.details || ''}`
      : '';
    const provider =
      confirmItRemote === 'confirmed' ||
      confirmedViaRaw.toLowerCase().includes('confirm') ||
      confirmAuditText.includes('Confirm It')
        ? 'Confirm It'
        : akkedRemote === 'confirmed' ||
          confirmedViaRaw.toLowerCase().includes('akked') ||
          confirmedViaRaw.includes('أكد') ||
          confirmAuditText.includes('Akked') ||
          confirmAuditText.includes('أكد')
        ? 'أكد (Akked)'
        : confirmedViaRaw || null;

    return {
      status: 'confirmed',
      provider,
      label: provider ? `✓ مؤكد عبر ${provider}` : '✓ تم تأكيد العنوان والمنتجات',
      sublabel: helpRequested ? 'تمت معالجة طلب المساعدة وتأكيد الطلب' : null,
      isConfirmed: true,
      isCancelled: false,
      helpRequested,
      helpMessage,
      cancellationReason,
      hasCustomCancelReason,
      automatedSendsCount,
    };
  }

  // 3. Active Help Request (customer asked for help on WhatsApp and hasn't confirmed or cancelled yet)
  if (helpRequested) {
    return {
      status: 'help_requested',
      provider: 'Confirm It',
      label: 'العميل طلب مساعدة (Confirm It)',
      sublabel: helpMessage || 'تم إرسال التأكيد وطلب العميل التواصل على واتساب',
      isConfirmed: false,
      isCancelled: false,
      helpRequested: true,
      helpMessage,
      cancellationReason,
      hasCustomCancelReason,
      automatedSendsCount,
    };
  }

  // 4. Unreachable on Confirm It
  if (confirmItRemote === 'unreachable') {
    return {
      status: 'unreachable',
      provider: 'Confirm It',
      label: 'لم يرد العميل (Confirm It)',
      sublabel: 'تم إرسال رسالة التأكيد ولم يتم الرد',
      isConfirmed: false,
      isCancelled: false,
      helpRequested: false,
      helpMessage,
      cancellationReason,
      hasCustomCancelReason,
      automatedSendsCount,
    };
  }

  // 5. Sent & Waiting for customer reply
  if (confirmItSent || akkedSent) {
    const provider = confirmItSent ? 'Confirm It' : 'أكد (Akked)';
    return {
      status: 'waiting',
      provider,
      label: `بانتظار رد العميل (${provider})`,
      sublabel: 'تم إرسال رسالة التأكيد على واتساب',
      isConfirmed: false,
      isCancelled: false,
      helpRequested: false,
      helpMessage,
      cancellationReason,
      hasCustomCancelReason,
      automatedSendsCount,
    };
  }

  // 6. Pending review
  return {
    status: 'pending',
    provider: null,
    label: 'بانتظار المراجعة والتأكيد',
    sublabel: null,
    isConfirmed: false,
    isCancelled: false,
    helpRequested: false,
    helpMessage,
    cancellationReason,
    hasCustomCancelReason,
    automatedSendsCount,
  };
}

