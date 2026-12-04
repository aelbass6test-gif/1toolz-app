import { Order, Settings } from '../types';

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

export function hasPendingConfirmItOrders(orders: unknown): boolean {
  if (!Array.isArray(orders)) return false;
  return orders.some((order: any) => {
    const sync = order?.confirmItSync;
    if (!sync) return false;
    const normalizedRemote = normalizeConfirmItStatus(sync.remoteStatus);
    if (normalizedRemote === 'pending') return true;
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
  return false;
}

export function isWhatsAppApiEnabled(settings?: Partial<Settings> | null): boolean {
  if (!settings) return false;
  const platWa = (settings as any).platformConfigs?.whatsapp;
  if (platWa?.isActive === false) return false;

  const wa = settings.whatsappConfig;
  const waHasCredentials = Boolean(
    wa?.accessToken?.trim() ||
    wa?.token?.trim() ||
    wa?.phoneNumberId?.trim() ||
    wa?.instanceId?.trim() ||
    wa?.isConnected
  );
  if (wa?.isActive === true && waHasCredentials) {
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
    Boolean(platWa?.apiKey?.trim() || metaHasCredentials || waHasCredentials)
  ) {
    return true;
  }

  return false;
}

export function getActiveConfirmationProvider(
  settings?: Partial<Settings> | null
): 'Confirm It' | 'Akked' | 'WhatsApp API' | null {
  if (!settings) return null;
  if (isConfirmItEnabled(settings)) return 'Confirm It';

  const connectedPlatforms = settings.connectedPlatforms || [];
  const platformConfigs = (settings as any).platformConfigs || {};
  const akkedLinked =
    Boolean(settings.akkedIntegration?.isActive && settings.akkedIntegration?.apiKey) ||
    Boolean(
      connectedPlatforms.includes('akked') &&
      platformConfigs.akked?.isActive !== false &&
      Boolean(platformConfigs.akked?.apiKey)
    ) ||
    Boolean(
      (settings.storeWebhooks || []).some(
        (webhook: any) =>
          webhook?.isActive !== false && String(webhook?.url || '').toLowerCase().includes('akked')
      )
    );
  if (akkedLinked) return 'Akked';

  if (isWhatsAppApiEnabled(settings)) return 'WhatsApp API';
  return null;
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
}

/**
 * Applies a Confirm It customer reply (confirmed / cancelled / unreachable / helpRequested)
 * to a store order using the same automation workflow as Meta WhatsApp API:
 * configurable target status, notes + internalNotes, auditLogs, confirmationLogs,
 * cancellation reason, and optional auto-creation of Bosta shipment on confirm.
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
  const remoteHelpRequested = Boolean(
    remote?.help_requested ||
    remote?.support_requested ||
    remote?.needs_support ||
    remoteStatus.includes('help') ||
    remoteStatus.includes('support') ||
    String(remote?.support || '').includes('مساعدة')
  );

  const prevSync = currentOrder.confirmItSync || {};
  const remoteChanged =
    prevSync.remoteStatus !== remoteStatus ||
    Boolean(prevSync.helpRequested) !== remoteHelpRequested ||
    prevSync.confirmItOrderId !== remote?.id;

  if (!remoteChanged) {
    return {
      changed: false,
      updatedOrder: currentOrder,
      confirmedIncrement: 0,
      cancelledIncrement: 0,
      unreachableIncrement: 0,
      preservedCarrierIncrement: 0,
      shouldAutoCreateBosta: false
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

  const hasCarrierWaybill = [
    currentOrder.waybillNumber,
    currentOrder.bostaTrackingNumber,
    currentOrder.bostaDeliveryId,
    currentOrder.turboTrackingNumber,
    currentOrder.turboDeliveryId
  ].some((raw) => {
    const val = String(raw || '').trim();
    if (!val) return false;
    const lower = val.toLowerCase();
    if (['-', '—', 'null', 'undefined', 'none', 'n/a', 'na', 'بدون'].includes(lower)) return false;
    if (/^https?:\/\//i.test(val)) return false;
    return true;
  });
  const currentStatusStr = String(currentOrder.status || '');
  const alreadyWithCarrier =
    CONFIRMIT_CARRIER_DISPATCHED_STATUSES.has(currentStatusStr) ||
    (currentStatusStr === 'قيد_التنفيذ' && hasCarrierWaybill);
  const preserveLocalStatus = alreadyWithCarrier || isConfirmItTerminalOrderStatus(currentStatusStr);

  let confirmedIncrement = 0;
  let cancelledIncrement = 0;
  let unreachableIncrement = 0;
  let preservedCarrierIncrement = 0;
  let shouldAutoCreateBosta = false;

  if (prevSync.remoteStatus !== remoteStatus) {
    if (remoteStatus === 'confirmed') {
      if (!preserveLocalStatus) {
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
      } else if (alreadyWithCarrier) {
        preservedCarrierIncrement = 1;
        appendNote(`[Confirm It] أكد العميل الطلب عبر Confirm It (تم الإبقاء على حالة الشحن الحالية: ${currentStatusStr})`);
        pushAudit('رد Confirm It', `أكد العميل الطلب عبر Confirm It مع الإبقاء على حالة الشحن الحالية (${currentStatusStr})`);
      }
    } else if (remoteStatus === 'cancelled') {
      const cancelReason = String(
        remote?.cancellation_reason ||
        remote?.cancel_reason ||
        remote?.reason ||
        ''
      ).trim();
      const effectiveReason = cancelReason || 'ألغى العميل الطلب عبر واتساب (Confirm It)';

      if (!preserveLocalStatus) {
        const targetStatus = workflow.cancelledStatus === 'keep' ? currentStatusStr : workflow.cancelledStatus;
        if (targetStatus && updatedOrder.status !== targetStatus) {
          updatedOrder.status = targetStatus;
        }
        if (updatedOrder.status === 'ملغي' && !hasCarrierWaybill) {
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
        updatedOrder.cancelledAt = remote?.responded_at || nowIso;
        updatedOrder.cancelledVia = 'Confirm It';
        updatedOrder.cancellationReason = updatedOrder.cancellationReason || effectiveReason;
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
      } else if (alreadyWithCarrier) {
        appendNote(`[Confirm It] ألغى العميل الطلب عبر Confirm It (تم الإبقاء على حالة الشحن الحالية: ${currentStatusStr})`);
        pushAudit('رد Confirm It (إلغاء بعد الشحن)', `ألغى العميل الطلب عبر Confirm It مع الإبقاء على حالة الشحن الحالية (${currentStatusStr})`);
        existingLogs.push({
          id: `ci_sync_${Date.now()}_${logSuffix}`,
          timestamp: remote?.responded_at || nowIso,
          action: 'cancelled',
          note: 'ألغى العميل الطلب عبر Confirm It بعد الشحن',
          performedBy: 'Confirm It'
        });
        cancelledIncrement = 1;
        preservedCarrierIncrement = 1;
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

  if (remoteHelpRequested && !prevSync.helpRequested) {
    if (!preserveLocalStatus && workflow.helpRequestedStatus !== 'keep') {
      updatedOrder.status = workflow.helpRequestedStatus;
    }
    appendNote(`[Confirm It] طلب العميل المساعدة / تعديل البيانات عبر واتساب (${timeLabel})`);
    pushAudit(
      'طلب مساعدة عبر Confirm It',
      `ضغط العميل طلب الدعم/المساعدة عبر Confirm It -> الحالة: ${updatedOrder.status}`
    );
    existingLogs.push({
      id: `ci_sync_sup_${Date.now()}_${logSuffix}`,
      timestamp: nowIso,
      action: 'support_requested',
      note: 'طلب العميل مساعدة / تواصل مع الدعم عبر Confirm It',
      performedBy: 'Confirm It'
    });
  }

  updatedOrder.confirmationLogs = existingLogs;
  updatedOrder.auditLogs = existingAuditLogs;
  updatedOrder.confirmItSync = {
    status: prevSync.status || 'sent',
    sentAt: prevSync.sentAt || remote?.created_at || nowIso,
    orderNumberSent: prevSync.orderNumberSent || extRef,
    statusCode: prevSync.statusCode || 201,
    remoteStatus,
    remoteUpdatedAt: remote?.responded_at || nowIso,
    confirmItOrderId: typeof remote?.id === 'number' ? remote.id : prevSync.confirmItOrderId,
    helpRequested: remoteHelpRequested || Boolean(prevSync.helpRequested)
  };
  updatedOrder.updatedAt = nowIso;

  return {
    changed: true,
    updatedOrder,
    confirmedIncrement,
    cancelledIncrement,
    unreachableIncrement,
    preservedCarrierIncrement,
    shouldAutoCreateBosta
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
