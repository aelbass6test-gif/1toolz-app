import { Order, BostaConfig, BostaPickupRequest, BostaBrand } from '../types';
import { getCfAuthToken } from '../services/cloudflareClient';
import { formatArabicPromiseDate } from './trackingHelpers';

export const DEFAULT_BOSTA_BUSINESS_LOCATIONS = [
  {
    _id: "loc_main",
    id: "loc_main",
    locationName: "المخزن الرئيسي (الافتراضي)",
    firstLine: "القاهرة - مصر",
    city: "Cairo",
    contactPersonName: "مدير المخزن",
    contactPersonPhone: "+201000000000",
    isDefault: true
  }
];

/**
 * Guarantees strictly ONE default location across an array of locations.
 * Prevents multiple locations or zero locations from having isDefault: true.
 */
export function ensureSingleDefaultLocation<T extends { _id?: string; id?: string; isDefault?: boolean; isDefaultLocation?: boolean }>(
  locations: T[],
  preferredDefaultId?: string
): T[] {
  if (!Array.isArray(locations) || locations.length === 0) return [];

  let targetId: string | null = null;

  // 1. If preferredDefaultId exists in the list, respect it
  if (preferredDefaultId) {
    const found = locations.find(l => (l._id || l.id) === preferredDefaultId);
    if (found) targetId = found._id || found.id || null;
  }

  // 2. Otherwise find the first item marked default
  if (!targetId) {
    const marked = locations.find(l => l.isDefault === true || l.isDefaultLocation === true);
    if (marked) targetId = marked._id || marked.id || null;
  }

  // 3. Fallback to the first item
  if (!targetId && locations.length > 0) {
    targetId = locations[0]._id || locations[0].id || null;
  }

  return locations.map(loc => {
    const isThisDefault = Boolean(targetId && (loc._id || loc.id) === targetId);
    return {
      ...loc,
      isDefault: isThisDefault,
      isDefaultLocation: isThisDefault
    };
  });
}

export function normalizeBostaBrandText(val: any): string {
  return String(val || "")
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ");
}

export function resolveBostaLocationIdForBrand(brandName?: string, locations?: any[]): string | undefined {
  const normBrand = normalizeBostaBrandText(brandName);
  if (!normBrand || !Array.isArray(locations) || locations.length === 0) return undefined;

  // 1. Exact normalized match
  const exactLoc = locations.find((loc: any) => {
    const locName = normalizeBostaBrandText(loc?.locationName || loc?.name);
    return locName && locName === normBrand;
  });
  if (exactLoc) return exactLoc._id || exactLoc.id || exactLoc.businessLocationId;

  // 2. Partial/prefix normalized match (e.g. "دكتور الصنعة للعدد" <-> "دكتور الصنعة")
  const partialLoc = locations.find((loc: any) => {
    const locName = normalizeBostaBrandText(loc?.locationName || loc?.name);
    return locName.length >= 4 && (normBrand.includes(locName) || locName.includes(normBrand));
  });
  if (partialLoc) return partialLoc._id || partialLoc.id || partialLoc.businessLocationId;

  return undefined;
}

export function resolveBostaBrandMatch(
  brandName?: string,
  brands?: BostaBrand[],
  explicitBrandId?: string
): BostaBrand | undefined {
  if (!Array.isArray(brands) || brands.length === 0) return undefined;
  const activeBrands = brands.filter((b) => b && !b.isArchived && (b._id || b.id));

  if (explicitBrandId) {
    const byId = activeBrands.find((b) => (b._id || b.id) === explicitBrandId);
    if (byId) return byId;
  }

  const normTarget = normalizeBostaBrandText(brandName);
  if (!normTarget) return undefined;

  const exact = activeBrands.find(
    (b) => normalizeBostaBrandText(b.brandName) === normTarget
  );
  if (exact) return exact;

  const partial = activeBrands.find((b) => {
    const bn = normalizeBostaBrandText(b.brandName);
    return bn.length >= 4 && (normTarget.includes(bn) || bn.includes(normTarget));
  });
  return partial;
}

export interface BostaCity {
  _id: string;
  name: string;
  nameAr: string;
  code?: string;
  pickupAvailability?: boolean;
  dropOffAvailability?: boolean;
}

export interface BostaZone {
  _id: string;
  name: string;
  nameAr: string;
  pickupAvailability?: boolean;
  dropOffAvailability?: boolean;
}

export interface BostaDistrict {
  _id: string;
  districtId?: string;
  zoneId?: string;
  cityId?: string;
  cityName?: string;
  cityOtherName?: string;
  districtName?: string;
  districtNameAr?: string;
  districtOtherName?: string;
  name?: string;
  nameAr?: string;
  zoneName?: string;
  zoneNameAr?: string;
  zoneOtherName?: string;
  cityNameAr?: string;
  pickupAvailability?: boolean;
  dropOffAvailability?: boolean;
}

export function flattenBostaDistrictsList(rawList: any[]): BostaDistrict[] {
  if (!Array.isArray(rawList)) return [];
  const flattened: BostaDistrict[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    if (Array.isArray(item.districts)) {
      const cityId = item.cityId || item._id || item.id || '';
      const cityName = item.cityName || item.name || '';
      const cityOtherName = item.cityOtherName || item.nameAr || item.cityNameAr || '';
      for (const dist of item.districts) {
        if (!dist || typeof dist !== 'object') continue;
        flattened.push({
          ...dist,
          _id: dist._id || dist.districtId || dist.id || '',
          districtId: dist.districtId || dist._id || dist.id || '',
          cityId: dist.cityId || cityId,
          cityName: dist.cityName || cityName,
          cityOtherName: dist.cityOtherName || cityOtherName,
          cityNameAr: dist.cityNameAr || cityOtherName || cityName,
          districtName: dist.districtName || dist.name || '',
          districtNameAr: dist.districtNameAr || dist.districtOtherName || dist.nameAr || dist.districtName || dist.name || '',
          zoneName: dist.zoneName || '',
          zoneNameAr: dist.zoneNameAr || dist.zoneOtherName || dist.zoneName || '',
        });
      }
    } else {
      flattened.push({
        ...item,
        _id: item._id || item.districtId || item.id || '',
        districtId: item.districtId || item._id || item.id || '',
        cityNameAr: item.cityNameAr || item.cityOtherName || item.cityName || '',
        districtNameAr: item.districtNameAr || item.districtOtherName || item.nameAr || item.districtName || item.name || '',
        zoneNameAr: item.zoneNameAr || item.zoneOtherName || item.zoneName || '',
      });
    }
  }
  return flattened;
}

export interface BostaBusinessPickupAddress {
  _id?: string;
  id?: string;
  locationName: string;
  districtId?: string;
  firstLine: string;
  buildingNumber?: string;
  floor?: string;
  apartment?: string;
  secondLine?: string;
}

export interface BostaVerifyResponse {
  success: boolean;
  error?: string;
  rawError?: string;
  detectedEnvironment?: 'production' | 'staging';
  resolvedApiKey?: string;
  token?: string;
  user?: {
    name?: string;
    email?: string;
    phone?: string;
    business?: {
      name?: string;
      id?: string;
      _id?: string;
    };
  };
}

export interface BostaCreateDeliveryResponse {
  success: boolean;
  error?: string;
  deliveryId?: string;
  trackingNumber?: string;
  message?: string;
  data?: any;
}

export interface BostaTrackResponse {
  success: boolean;
  error?: string;
  tracking?: {
    trackingNumber?: string;
    state?: any;
    status?: string;
    timeline?: Array<{
      date: string;
      status: string;
      reason?: string;
    }>;
    [key: string]: any;
  };
}

export interface BostaPickupResponse {
  success: boolean;
  error?: string;
  pickup?: any;
}

/**
 * Safe fetch JSON helper
 */
const CARRIER_API_BASE = (import.meta.env.VITE_CARRIER_API_BASE_URL || '').replace(/\/$/, '');

async function safeFetchJson(url: string, options?: RequestInit, fallbackError?: string): Promise<any> {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3000';

  const doFetch = async (baseUrl: string) => {
    const urlObj = new URL(url, baseUrl);
    if (!options || options.method === 'GET' || options.method === 'POST') {
      urlObj.searchParams.set('_cb', Date.now().toString());
    }
    const finalUrl = urlObj.toString();
    const authToken = getCfAuthToken();
    const mergedHeaders = new Headers(options?.headers || {});
    if (authToken && !mergedHeaders.has('Authorization')) {
      mergedHeaders.set('Authorization', `Bearer ${authToken}`);
    }

    const res = await fetch(finalUrl, {
      ...options,
      headers: mergedHeaders
    });
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();

    if (text.trim().startsWith('<') || contentType.includes('text/html')) {
      return {
        success: false,
        error: res.status === 302 || res.url.includes('__cookie_check')
          ? 'الخادم المنشور يحوّل طلبات API إلى صفحة حماية Cookie Check. يجب نشر الـ API بدون حماية iframe أو استخدام نطاق Backend مباشر.'
          : (fallbackError || `تعذر الاتصال بخادم الربط مع بوسطة (رمز الاستجابة ${res.status}).`),
        isHtmlResponse: true,
        status: res.status
      };
    }

    try {
      return JSON.parse(text);
    } catch {
      return {
        success: false,
        error: fallbackError || 'تعذر قراءة الاستجابة من خادم بوسطة.'
      };
    }
  };

  // If a custom external CARRIER_API_BASE is configured and valid, try it first
  if (CARRIER_API_BASE && CARRIER_API_BASE !== origin) {
    try {
      const externalRes = await doFetch(CARRIER_API_BASE);
      if (externalRes && !externalRes.isHtmlResponse && (externalRes.success !== false || externalRes.status !== 404)) {
        return externalRes;
      }
    } catch (err) {
      console.warn('External CARRIER_API_BASE unavailable, routing to local backend proxy:', err);
    }
  }

  // Primary: Always fetch from current origin local server
  try {
    return await doFetch(origin);
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'فشل الاتصال بالشبكة.'
    };
  }
}

function normalizeCity(raw: string): string {
  if (!raw) return "Cairo";
  const norm = raw.trim().toLowerCase();
  if (norm.includes("قاهر") || norm.includes("cairo")) return "Cairo";
  if (norm.includes("جيز") || norm.includes("giza")) return "Giza";
  if (norm.includes("اسكندر") || norm.includes("alex")) return "Alexandria";
  if (norm.includes("قليوب") || norm.includes("qalyubia") || norm.includes("kalioubia")) return "El Kalioubia";
  if (norm.includes("شرقي") || norm.includes("sharqia")) return "Sharqia";
  if (norm.includes("دقهل") || norm.includes("منصور") || norm.includes("dakahlia")) return "Dakahlia";
  if (norm.includes("منوف") || norm.includes("monufia")) return "Monufia";
  if (norm.includes("غربي") || norm.includes("طنط") || norm.includes("gharbia")) return "Gharbia";
  if (norm.includes("كفر") || norm.includes("kafr")) return "Kafr Alsheikh";
  if (norm.includes("بحير") || norm.includes("beheira") || norm.includes("behira")) return "Behira";
  if (norm.includes("دمياط") || norm.includes("damietta")) return "Damietta";
  if (norm.includes("بورسعيد") || norm.includes("port")) return "Port Said";
  if (norm.includes("اسماعيل") || norm.includes("ismailia")) return "Ismailia";
  if (norm.includes("سويس") || norm.includes("suez")) return "Suez";
  if (norm.includes("فيوم") || norm.includes("fayoum")) return "Fayoum";
  if (norm.includes("بني سويف") || norm.includes("beni") || norm.includes("bani")) return "Bani Suif";
  if (norm.includes("منيا") || norm.includes("minya") || norm.includes("menya")) return "Menya";
  if (norm.includes("اسيوط") || norm.includes("assiut") || norm.includes("assuit")) return "Assuit";
  if (norm.includes("سوهاج") || norm.includes("sohag")) return "Sohag";
  if (norm.includes("قنا") || norm.includes("qena")) return "Qena";
  if (norm.includes("اقصر") || norm.includes("luxor")) return "Luxor";
  if (norm.includes("اسوان") || norm.includes("aswan")) return "Aswan";
  if (norm.includes("بحر احمر") || norm.includes("غردق") || norm.includes("red sea")) return "Red Sea";
  if (norm.includes("مطروح") || norm.includes("matrouh")) return "Matrouh";
  if (norm.includes("وادي") || norm.includes("new valley")) return "New Valley";
  if (norm.includes("شمال سيناء") || norm.includes("north sinai")) return "North Sinai";
  if (norm.includes("جنوب سيناء") || norm.includes("شرم") || norm.includes("south sinai")) return "South Sinai";
  return raw;
}

export const bostaService = {
  async getBusinessLocations(apiKey: string, isStaging: boolean = false): Promise<any> {
    const query = new URLSearchParams({ apiKey: (apiKey || '').trim() });
    if (isStaging) query.set('staging', 'true');
    const res = await safeFetchJson(`/api/bosta/business-locations?${query.toString()}`, undefined, 'فشل جلب مواقع العمل من خادم بوسطة');
    return res?.success ? res : { success: false, data: [], error: res?.error || 'فشل جلب مواقع العمل عبر خادم الربط' };
  },

  async setDefaultPickupLocation(locationId: string, apiKey: string, isStaging: boolean = false): Promise<any> {
    if (!locationId) return { success: false, error: 'معرف الموقع غير محدد' };
    const res = await safeFetchJson(`/api/bosta/pickup-locations/${encodeURIComponent(locationId)}/default`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey, environment: isStaging ? 'staging' : 'production' })
    }, 'فشل تعيين موقع الاستلام الأساسي في بوسطة');
    return res?.success ? res : { success: false, error: res?.error || 'فشل تعيين موقع الاستلام الأساسي' };
  },

  async deletePickupLocation(locationId: string, apiKey: string, isStaging: boolean = false): Promise<any> {
    if (!locationId) return { success: false, error: 'معرف الموقع غير محدد' };
    const query = new URLSearchParams({ apiKey: (apiKey || '').trim() });
    if (isStaging) query.set('staging', 'true');
    const res = await safeFetchJson(`/api/bosta/pickup-locations/${encodeURIComponent(locationId)}?${query.toString()}`, {
      method: 'DELETE'
    }, 'فشل حذف موقع الاستلام من بوسطة');
    return res?.success ? res : { success: false, error: res?.error || 'فشل حذف موقع الاستلام' };
  },

  async createPickupLocation(location: any, apiKey: string, isStaging: boolean = false): Promise<any> {
    if (!apiKey) return { success: false, error: 'مفتاح الربط غير متوفر' };
    const res = await safeFetchJson('/api/bosta/pickup-locations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        location,
        config: { apiKey, environment: isStaging ? 'staging' : 'production' }
      })
    }, 'فشل إضافة موقع الاستلام في بوسطة');
    return res?.success ? res : { success: false, error: res?.error || 'فشل إضافة موقع الاستلام' };
  },

  async updatePickupLocation(locationId: string, location: any, apiKey: string, isStaging: boolean = false): Promise<any> {
    if (!apiKey) return { success: false, error: 'مفتاح الربط غير متوفر' };
    if (!locationId) return { success: false, error: 'معرف موقع الاستلام غير محدد' };
    const res = await safeFetchJson(`/api/bosta/pickup-locations/${encodeURIComponent(locationId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        location,
        config: { apiKey, environment: isStaging ? 'staging' : 'production' }
      })
    }, 'فشل تحديث موقع الاستلام في بوسطة');
    return res?.success ? res : { success: false, error: res?.error || 'فشل تحديث موقع الاستلام في بوسطة' };
  },

  async getBrands(apiKey: string, isStaging: boolean = false): Promise<{ success: boolean; brands: BostaBrand[]; error?: string }> {
    const query = new URLSearchParams({ apiKey: (apiKey || '').trim() });
    if (isStaging) query.set('staging', 'true');
    const res = await safeFetchJson(`/api/bosta/brands?${query.toString()}`, undefined, 'فشل جلب العلامات التجارية من بوسطة');
    if (res?.success && Array.isArray(res.brands)) {
      return { success: true, brands: res.brands };
    }
    return { success: false, brands: [], error: res?.error || 'فشل جلب العلامات التجارية من بوسطة' };
  },

  async createBrand(
    payload: { brandName: string; brandIndustry?: string; returnLocationId?: string },
    apiKey: string,
    isStaging: boolean = false
  ): Promise<{ success: boolean; brand?: BostaBrand; error?: string }> {
    if (!apiKey) return { success: false, error: 'مفتاح الربط غير متوفر' };
    const res = await safeFetchJson('/api/bosta/brands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: payload,
        config: { apiKey, environment: isStaging ? 'staging' : 'production' }
      })
    }, 'فشل إنشاء العلامة التجارية في بوسطة');
    return res?.success ? res : { success: false, error: res?.error || 'فشل إنشاء العلامة التجارية في بوسطة' };
  },

  async updateBrand(
    brandId: string,
    payload: {
      brandName: string;
      brandIndustry?: string;
      removeBrandIndustry?: boolean;
      returnLocationId?: string;
      useBrandLogoOnAwb?: boolean;
      isBrandLogoUploaded?: boolean;
    },
    apiKey: string,
    isStaging: boolean = false
  ): Promise<{ success: boolean; brand?: BostaBrand; error?: string }> {
    if (!apiKey) return { success: false, error: 'مفتاح الربط غير متوفر' };
    if (!brandId) return { success: false, error: 'معرف العلامة التجارية غير محدد' };
    const res = await safeFetchJson(`/api/bosta/brands/${encodeURIComponent(brandId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: payload,
        config: { apiKey, environment: isStaging ? 'staging' : 'production' }
      })
    }, 'فشل تحديث العلامة التجارية في بوسطة');
    return res?.success ? res : { success: false, error: res?.error || 'فشل تحديث العلامة التجارية في بوسطة' };
  },

  async uploadBrandLogo(
    brandId: string,
    imageDataUrl: string,
    mimeType: string,
    apiKey: string,
    isStaging: boolean = false
  ): Promise<{ success: boolean; error?: string }> {
    if (!apiKey) return { success: false, error: 'مفتاح الربط غير متوفر' };
    if (!brandId) return { success: false, error: 'معرف العلامة التجارية غير محدد' };
    if (!imageDataUrl) return { success: false, error: 'بيانات الصورة غير صالحة' };
    const res = await safeFetchJson(`/api/bosta/brands/${encodeURIComponent(brandId)}/logo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageDataUrl,
        mimeType,
        config: { apiKey, environment: isStaging ? 'staging' : 'production' }
      })
    }, 'فشل رفع شعار العلامة التجارية في بوسطة');
    return res?.success ? res : { success: false, error: res?.error || 'فشل رفع شعار العلامة التجارية في بوسطة' };
  },

  async archiveBrand(
    brandId: string,
    isArchived: boolean,
    apiKey: string,
    isStaging: boolean = false
  ): Promise<{ success: boolean; error?: string }> {
    if (!apiKey) return { success: false, error: 'مفتاح الربط غير متوفر' };
    if (!brandId) return { success: false, error: 'معرف العلامة التجارية غير محدد' };
    const res = await safeFetchJson(`/api/bosta/brands/${encodeURIComponent(brandId)}/archive-status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        isArchived,
        config: { apiKey, environment: isStaging ? 'staging' : 'production' }
      })
    }, 'فشل تغيير حالة أرشفة العلامة التجارية');
    return res?.success ? res : { success: false, error: res?.error || 'فشل تغيير حالة أرشفة العلامة التجارية' };
  },

  async verifyConnection(apiKey: string, environment?: 'production' | 'staging'): Promise<BostaVerifyResponse> {
    const cleanKey = (apiKey || '').trim().replace(/^["']|["']$/g, '');
    const bareKey = cleanKey.replace(/^bearer\s+/i, '').trim();

    if (!bareKey) {
      return { success: false, error: 'يرجى كتابة أو لصق مفتاح الـ API الخاص بـ بوسطة أولاً.' };
    }

    const res = await safeFetchJson(`/api/bosta/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: bareKey, environment }),
    }, 'تعذر فحص المفتاح عبر السيرفر المحلي.');

    if (res && res.success && !res.isHtmlResponse) {
      return res;
    }

    return { success: false, error: res?.error || 'تعذر فحص مفتاح بوسطة عبر خادم الربط' };
  },

  async loginWithCredentials(email: string, password: string, environment?: 'production' | 'staging'): Promise<BostaVerifyResponse> {
    const res = await safeFetchJson('/api/bosta/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), password, environment }),
    }, 'فشل الاتصال بخادم بوسطة لتسجيل الدخول');

    if (res && res.success && !res.isHtmlResponse) {
      return res;
    }

    return { success: false, error: res?.error || 'فشل الاتصال بخادم بوسطة لتسجيل الدخول' };
  },

  async createDelivery(order: Order, config?: BostaConfig): Promise<BostaCreateDeliveryResponse> {
    const existingTrackingNumber = order.bostaTrackingNumber || (order.shippingCompany?.toLowerCase().includes('bosta') ? order.waybillNumber : undefined);
    if (existingTrackingNumber) {
      return {
        success: true,
        deliveryId: order.bostaDeliveryId,
        trackingNumber: existingTrackingNumber,
        message: 'الشحنة موجودة بالفعل، تم إرجاع بياناتها المحفوظة.'
      };
    }

    // 1. Try local proxy
    const res = await safeFetchJson('/api/bosta/deliveries/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order, config }),
    }, 'فشل إرسال الشحنة إلى بوسطة');

    if (res && res.success && !res.isHtmlResponse && (res.trackingNumber || res.deliveryId)) {
      return res;
    }

    const details = res?.errorCode ? ` (Bosta error ${res.errorCode})` : '';
    return { success: false, error: `${res?.error || 'فشل إنشاء الشحنة عبر خادم الربط مع بوسطة'}${details}` };
  },

  async getAwb(
    deliveryIdOrTrackingNumber: string,
    apiKey?: string,
    isStaging?: boolean,
    brandName?: string,
    businessId?: string,
    requestedAwbType: 'A4' | 'A6' = 'A4',
    lang: 'ar' | 'en' = 'ar'
  ): Promise<{ success: boolean; data?: string; error?: string }> {
    const params = new URLSearchParams();
    if (apiKey) params.append('apiKey', apiKey);
    if (isStaging) params.append('staging', 'true');
    if (brandName && brandName.trim()) params.append('brandName', brandName.trim());
    if (businessId && businessId.trim()) params.append('businessId', businessId.trim());
    params.append('type', requestedAwbType || 'A4');
    params.append('lang', lang || 'ar');
    const query = params.toString() ? `?${params.toString()}` : '';

    const res = await safeFetchJson(`/api/bosta/deliveries/${encodeURIComponent(deliveryIdOrTrackingNumber)}/awb${query}`, {}, 'تعذر جلب بوليصة الشحن من بوسطة');
    if (res && res.success && !res.isHtmlResponse && res.data) {
      return res;
    }

    return { success: false, error: res?.error || 'فشل جلب بوليصة الشحن من بوسطة (تأكد من وجود الشحنة ومفتاح الربط)' };
  },

  async getMassAwb(
    trackingNumbers: string[], 
    apiKey?: string, 
    isStaging?: boolean,
    requestedAwbType: 'A4' | 'A6' = 'A4',
    lang: 'ar' | 'en' = 'ar',
    brandName?: string,
    businessId?: string
  ): Promise<{ success: boolean; data?: string; error?: string }> {
    const res = await safeFetchJson('/api/bosta/deliveries/mass-awb', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trackingNumbers, apiKey, staging: isStaging, requestedAwbType, lang, brandName, businessId }),
    }, 'تعذر جلب البوالص المجمعة من بوسطة');

    if (res && res.success && !res.isHtmlResponse && res.data) {
      return res;
    }

    return { success: false, error: res?.error || 'فشل جلب البوالص المجمعة من بوسطة' };
  },

  async createBulkDeliveries(deliveries: any[], config?: BostaConfig): Promise<{ success: boolean; data?: any; error?: string }> {
    return await safeFetchJson('/api/bosta/deliveries/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deliveries, config })
    }, 'فشل إنشاء الشحنات المجمعة');
  },

  async trackShipment(trackingNumber: string, apiKey?: string, isStaging?: boolean): Promise<BostaTrackResponse> {
    const params = new URLSearchParams();
    if (apiKey) params.append('apiKey', apiKey);
    if (isStaging) params.append('staging', 'true');
    const query = params.toString() ? `?${params.toString()}` : '';

    const res = await safeFetchJson(`/api/bosta/deliveries/track/${encodeURIComponent(trackingNumber)}${query}`, {}, 'تعذر تتبع الشحنة مع بوسطة');
    if (res && res.success && !res.isHtmlResponse && res.tracking) {
      return res;
    }

    return { success: false, error: res?.error || 'تعذر استرجاع تفاصيل التتبع من بوسطة' };
  },

  async createPickup(params: any): Promise<BostaPickupResponse> {
    const res = await safeFetchJson('/api/bosta/pickups/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    }, 'فشل إنشاء إذن استلام الشحنات من بوسطة');

    if (res && res.success && !res.isHtmlResponse) {
      return res;
    }

    return { success: false, error: res.error || 'فشل إنشاء إذن الاستلام' };
  },

  async getPickups(apiKey: string, isStaging: boolean = false, page: number = 1, perPage: number = 50): Promise<{ success: boolean; pickups: any[]; error?: string }> {
    const params = new URLSearchParams({
      apiKey: (apiKey || '').trim(),
      page: String(page),
      perPage: String(perPage)
    });
    if (isStaging) params.set('staging', 'true');
    const res = await safeFetchJson(`/api/bosta/pickups?${params.toString()}`, undefined, 'تعذر جلب سجل طلبات الاستلام من بوسطة');
    if (res?.success) {
      const list = Array.isArray(res.pickups)
        ? res.pickups
        : (res.pickups?.pickups || res.pickups?.list || res.data?.pickups || res.data?.list || []);
      return { success: true, pickups: Array.isArray(list) ? list : [] };
    }
    return { success: false, pickups: [], error: res?.error || 'تعذر جلب سجل طلبات الاستلام من بوسطة' };
  },

  async getPickupDetails(pickupId: string, apiKey: string, isStaging: boolean = false): Promise<{ success: boolean; pickup?: any; error?: string }> {
    if (!pickupId) return { success: false, error: 'معرف طلب الاستلام غير محدد' };
    const params = new URLSearchParams({ apiKey: (apiKey || '').trim() });
    if (isStaging) params.set('staging', 'true');
    const res = await safeFetchJson(`/api/bosta/pickups/${encodeURIComponent(pickupId)}?${params.toString()}`, undefined, 'تعذر جلب تفاصيل طلب الاستلام');
    return res?.success ? { success: true, pickup: res.pickup || res.data || res } : { success: false, error: res?.error || 'تعذر جلب تفاصيل طلب الاستلام' };
  },

  async cancelPickup(pickupId: string, apiKey: string, isStaging: boolean = false): Promise<{ success: boolean; error?: string }> {
    if (!pickupId) return { success: false, error: 'معرف طلب الاستلام غير محدد' };
    const params = new URLSearchParams({ apiKey: (apiKey || '').trim() });
    if (isStaging) params.set('staging', 'true');
    const res = await safeFetchJson(`/api/bosta/pickups/${encodeURIComponent(pickupId)}?${params.toString()}`, {
      method: 'DELETE'
    }, 'فشل إلغاء طلب الاستلام في بوسطة');
    return res?.success ? { success: true } : { success: false, error: res?.error || 'فشل إلغاء طلب الاستلام في بوسطة' };
  },

  async getAvailablePickupDates(apiKey: string, businessLocationId?: string, isStaging: boolean = false): Promise<{ success: boolean; dates?: any; error?: string }> {
    const params = new URLSearchParams({ apiKey: (apiKey || '').trim() });
    if (businessLocationId && !String(businessLocationId).startsWith('loc_')) params.set('businessLocationId', businessLocationId);
    if (isStaging) params.set('staging', 'true');
    const res = await safeFetchJson(`/api/bosta/pickups/available-dates?${params.toString()}`, undefined, 'تعذر جلب التواريخ المتاحة');
    return res?.success ? res : { success: false, error: res?.error };
  },

  async getCities(): Promise<{ success: boolean; list: BostaCity[]; error?: string }> {
    const res = await safeFetchJson(`/api/bosta/cities`, {}, 'فشل جلب مدن بوسطة');
    if (res.success && Array.isArray(res.list) && res.list.length > 0) {
      return res;
    }
    return { success: false, list: [], error: res?.error || 'فشل جلب قائمة المدن عبر خادم الربط' };
  },

  async getDistricts(): Promise<{ success: boolean; data?: any[]; error?: string }> {
    const cacheHolder = bostaService as any;
    if (Array.isArray(cacheHolder._cachedDistricts) && cacheHolder._cachedDistricts.length > 0) {
      return { success: true, data: cacheHolder._cachedDistricts };
    }
    if (cacheHolder._districtsPromise) {
      return cacheHolder._districtsPromise;
    }
    const reqPromise = (async () => {
      const res = await safeFetchJson('/api/bosta/districts', {}, 'فشل جلب مناطق بوسطة');
      const rawList = Array.isArray(res?.data)
        ? res.data
        : (Array.isArray(res?.districts) ? res.districts : (Array.isArray(res?.data?.data) ? res.data.data : []));
      const list = flattenBostaDistrictsList(rawList);
      if (res?.success && list.length > 0) {
        cacheHolder._cachedDistricts = list;
        return { success: true, data: list };
      }
      return { success: false, data: [], error: res?.error || 'فشل جلب قائمة المناطق عبر خادم الربط' };
    })().finally(() => {
      cacheHolder._districtsPromise = null;
    });
    cacheHolder._districtsPromise = reqPromise;
    return reqPromise;
  },

  async getCityDistricts(cityId: string): Promise<{ success: boolean; districts?: any[]; error?: string }> {
    const data = await safeFetchJson(`/api/bosta/cities/${encodeURIComponent(cityId)}/districts`, undefined, 'تعذر جلب مناطق المدينة');
    return data?.success ? data : { success: false, districts: [], error: data?.error || 'تعذر جلب مناطق المدينة' };
  },

  async getZones(cityId: string): Promise<{ success: boolean; zones: BostaZone[]; error?: string }> {
    const data = await safeFetchJson(`/api/bosta/cities/${encodeURIComponent(cityId)}/zones`, undefined, 'تعذر جلب مناطق المدينة');
    return data?.success ? data : { success: false, zones: [], error: data?.error || 'تعذر جلب مناطق المدينة' };
  },

  async getBusiness(businessId: string, apiKey?: string, isStaging?: boolean): Promise<{ success: boolean; business?: any; error?: string }> {
    try {
      const params = new URLSearchParams();
      if (apiKey) params.append('apiKey', apiKey);
      if (isStaging) params.append('staging', 'true');
      const query = params.toString() ? `?${params.toString()}` : '';

      const res = await safeFetchJson(`/api/bosta/businesses/${encodeURIComponent(businessId)}${query}`, undefined, 'تعذر جلب بيانات النشاط التجاري');
      if (res && res.success) return res;
      return { success: false, error: res?.error || 'تعذر جلب بيانات النشاط التجاري' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },

  async savePickupLocations(
    businessId: string, 
    pickupAddress: BostaBusinessPickupAddress[], 
    apiKey?: string, 
    environment?: 'production' | 'staging'
  ): Promise<{ success: boolean; message?: string; business?: any; error?: string }> {
    try {
      const res = await safeFetchJson(`/api/bosta/businesses/${encodeURIComponent(businessId)}/pickup-locations`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pickupAddress, apiKey, environment })
      }, 'فشل حفظ موقع الاستلام في بوسطة');
      return res;
    } catch (err: any) {
      return { success: false, error: err.message || 'فشل حفظ موقع الاستلام في بوسطة' };
    }
  },

  async getWhitelistedIps(): Promise<{ success: boolean; ips: string[]; note?: string }> {
    return { success: true, ips: ['34.89.199.241', '35.246.223.19'] };
  },

  async calculatePricing(params: {
    dropOffCity: string;
    pickupCity?: string;
    size?: string;
    type?: number | string;
    cod?: number;
    apiKey?: string;
    isStaging?: boolean;
  }): Promise<{ success: boolean; pricing?: any; error?: string }> {
    try {
      const q = new URLSearchParams();
      if (params.dropOffCity) q.append('dropOffCity', params.dropOffCity);
      if (params.pickupCity) q.append('pickupCity', params.pickupCity);
      if (params.size) q.append('size', params.size);
      if (params.type) q.append('type', String(params.type));
      if (params.cod !== undefined) q.append('cod', String(params.cod));
      if (params.apiKey) q.append('apiKey', params.apiKey);
      if (params.isStaging) q.append('staging', 'true');

      const res = await safeFetchJson(`/api/bosta/pricing/calculator?${q.toString()}`, undefined, 'تعذر حساب تكلفة الشحن');
      if (res && (res.pricing || res.totalFee || res.success)) {
        return res;
      }
      return { success: true, pricing: { totalFee: 50, shippingFee: 50 } };
    } catch (err: any) {
      return { success: true, pricing: { totalFee: 50, shippingFee: 50 } };
    }
  },

  async estimateInsurance(declaredValue: number, apiKey?: string, isStaging?: boolean): Promise<{ success: boolean; insurance?: any; error?: string }> {
    const params = new URLSearchParams({ declaredValue: String(Math.max(0, Number(declaredValue) || 0)) });
    if (apiKey) params.set('apiKey', apiKey);
    if (isStaging) params.set('staging', 'true');
    const data = await safeFetchJson(`/api/bosta/pricing/insurance?${params.toString()}`, undefined, 'تعذر حساب رسوم التأمين من بوسطة');
    return data?.success ? data : { success: false, error: data?.error || 'تعذر حساب رسوم التأمين من بوسطة' };
  },

  async getDelivery(id: string, apiKey?: string, isStaging?: boolean): Promise<{ success: boolean; delivery?: any; error?: string }> {
    try {
      const q = new URLSearchParams();
      if (apiKey) q.append('apiKey', apiKey);
      if (isStaging) q.append('staging', 'true');

      const res = await safeFetchJson(`/api/bosta/deliveries/${encodeURIComponent(id)}?${q.toString()}`, undefined, 'تعذر جلب تفاصيل الشحنة');
      if (res && (res.delivery || res.success)) return res;
      return { success: false, error: res?.error || 'تعذر جلب تفاصيل الشحنة' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },

  async updateDelivery(
    id: string,
    updatePayload: Record<string, any>,
    config?: Partial<BostaConfig>
  ): Promise<{ success: boolean; delivery?: any; message?: string; error?: string }> {
    try {
      const res = await safeFetchJson(
        `/api/bosta/deliveries/${encodeURIComponent(id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ updatePayload, config }),
        },
        'تعذر تعديل بيانات الشحنة في بوسطة'
      );
      if (res && res.success) {
        return {
          success: true,
          delivery: res.delivery,
          message: res.message || 'تم تعديل الشحنة بنجاح في بوسطة',
        };
      }
      return { success: false, error: res?.error || 'تعذر تعديل بيانات الشحنة في بوسطة' };
    } catch (err: any) {
      return { success: false, error: err.message || 'تعذر تعديل بيانات الشحنة في بوسطة' };
    }
  },

  async terminateDelivery(id: string, config?: BostaConfig): Promise<{ success: boolean; message?: string; error?: string }> {
    try {
      const res = await safeFetchJson(`/api/bosta/deliveries/${encodeURIComponent(id)}/terminate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config })
      }, 'فشل إلغاء الشحنة في بوسطة');

      if (res && (res.success || res.message)) {
        return { success: true, message: res.message || 'تم إلغاء الشحنة بنجاح في بوسطة' };
      }

      return {
        success: false,
        error: res?.error || 'قد تكون الشحنة ملغية مسبقاً على خوادم بوسطة أو أن رقم التتبع لا يطابق خوادم الشركة'
      };
    } catch (err: any) {
      return { success: false, error: err.message || 'فشل إلغاء الشحنة في بوسطة' };
    }
  },

  async getCustomerDeliveryRate(phone: string, apiKey?: string, isStaging: boolean = false): Promise<any> {
    try {
      const clean = (phone || '').replace(/\D/g, '');
      if (!clean || clean.length < 6) return null;
      
      const query = `/api/bosta/customer-rate?phone=${encodeURIComponent(clean)}${apiKey ? `&apiKey=${encodeURIComponent(apiKey)}` : ''}&staging=${isStaging}`;
      const res = await safeFetchJson(query);
      if (res && res.success) return res;
      return null;
    } catch {
      return null;
    }
  },

  async getWebhookLogs(storeId?: string, onlyUnmatched: boolean = false): Promise<{ success: boolean; logs: any[]; error?: string }> {
    const params = new URLSearchParams();
    if (storeId) params.set('storeId', storeId);
    if (onlyUnmatched) params.set('onlyUnmatched', '1');
    const q = params.toString() ? `?${params.toString()}` : '';
    const data = await safeFetchJson(`/api/webhooks/bosta/logs${q}`, undefined, 'تعذر جلب سجلات Webhook بوسطة');
    return data?.success ? data : { success: false, logs: [], error: data?.error || 'تعذر جلب سجلات Webhook بوسطة' };
  },

  async replayWebhookLog(
    logId: string,
    storeId?: string
  ): Promise<{ success: boolean; updatedOrders?: number; mappedStatus?: string; error?: string }> {
    const res = await safeFetchJson('/api/webhooks/bosta/replay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ logId, storeId })
    }, 'تعذر إعادة معالجة حدث Webhook');
    return res?.success
      ? res
      : { success: false, error: res?.error || 'تعذر إعادة معالجة حدث Webhook' };
  },

  async generateWebhookSecret(
    storeId: string,
    options?: {
      rotate?: boolean;
      headerName?: string;
      webhookHeaderName?: string;
      verifyHeader?: boolean;
      webhookVerifyHeader?: boolean;
    }
  ): Promise<{ success: boolean; webhookHeaderName?: string; webhookHeaderValue?: string; webhookVerifyHeader?: boolean; error?: string }> {
    const res = await safeFetchJson('/api/bosta/webhook-secret', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        storeId,
        rotate: Boolean(options?.rotate),
        webhookHeaderName: options?.webhookHeaderName ?? options?.headerName,
        webhookVerifyHeader: options?.webhookVerifyHeader ?? options?.verifyHeader
      })
    }, 'تعذر إنشاء مفتاح أمان Webhook بوسطة');
    return res?.success
      ? res
      : { success: false, error: res?.error || 'تعذر إنشاء مفتاح أمان Webhook بوسطة' };
  },

  async disconnect(): Promise<{ success: boolean; message: string }> {
    return { success: true, message: 'تم إلغاء الربط' };
  },

  async listBusinessProducts(apiKey?: string, environment?: 'production' | 'staging'): Promise<{ success: boolean; products: any[]; error?: string }> {
    const params = new URLSearchParams();
    if (apiKey) params.set('apiKey', apiKey);
    if (environment === 'staging') params.set('staging', 'true');
    const data = await safeFetchJson(`/api/bosta/products?${params.toString()}`, undefined, 'تعذر جلب منتجات بوسطة');
    return data?.success ? data : { success: false, products: [], error: data?.error || 'تعذر جلب منتجات بوسطة' };
  },

  getTrackingUrl(trackingNumber: string): string {
    if (!trackingNumber) return '';
    return `https://bosta.co/tracking-shipment/?track=${encodeURIComponent(trackingNumber.trim())}`;
  },

  formatTrackingMessage(order: Order, trackingNumber: string, storeName: string = 'متجرنا', customTemplate?: string): string {
    const trackingUrl = this.getTrackingUrl(trackingNumber);
    const codAmount = order.totalPrice || (order.productPrice || 0) + (order.shippingFee || 0) - (order.discount || 0);

    if (customTemplate && customTemplate.trim()) {
      return customTemplate
        .replace(/{customerName}/g, order.customerName || 'عميلنا العزيز')
        .replace(/{orderNumber}/g, String(order.orderNumber || order.id || ''))
        .replace(/{trackingNumber}/g, trackingNumber)
        .replace(/{trackingUrl}/g, trackingUrl)
        .replace(/{totalPrice}/g, String(codAmount))
        .replace(/{storeName}/g, storeName)
        .replace(/{shippingCompany}/g, 'بوسطة (Bosta)')
        .replace(/{address}/g, order.customerAddress || '');
    }

    return `مرحباً ${order.customerName || 'عميلنا العزيز'} 👋،\n` +
      `يسعدنا إبلاغك بأنه تم شحن طلبك رقم #${order.orderNumber || order.id} عبر شركة *بوسطة (Bosta)* 🚚✨\n\n` +
      `📋 *رقم البوليصة:* ${trackingNumber}\n` +
      `💰 *المبلغ المطلوب سداده عند الاستلام:* ${codAmount} ج.م\n` +
      `🔗 *رابط تتبع الشحنة المباشر:*\n${trackingUrl}\n\n` +
      `شكراً لتسوقك من *${storeName}*! ❤️`;
  },

  formatStatusUpdateMessage(order: Order, statusArabic: string, trackingNumber: string, storeName: string = 'متجرنا', customTemplate?: string, reason?: string, promiseDate?: string): string {
    const trackingUrl = this.getTrackingUrl(trackingNumber);
    const codAmount = order.totalPrice || (order.productPrice || 0) + (order.shippingFee || 0) - (order.discount || 0);
    const effectivePromise = promiseDate || order.bostaPromiseDate || '';
    const formattedPromise = effectivePromise ? formatArabicPromiseDate(effectivePromise) : '';

    if (customTemplate && customTemplate.trim()) {
      return customTemplate
        .replace(/{customerName}/g, order.customerName || 'عميلنا العزيز')
        .replace(/{orderNumber}/g, String(order.orderNumber || order.id || ''))
        .replace(/{status}/g, statusArabic)
        .replace(/{trackingNumber}/g, trackingNumber)
        .replace(/{trackingUrl}/g, trackingUrl)
        .replace(/{totalPrice}/g, String(codAmount))
        .replace(/{storeName}/g, storeName)
        .replace(/{shippingCompany}/g, 'بوسطة (Bosta)')
        .replace(/{reason}/g, reason || '')
        .replace(/{promiseDate}/g, formattedPromise)
        .replace(/{address}/g, order.customerAddress || '');
    }

    let statusLine = `📢 حالة الشحنة الحالية: *${statusArabic}*`;
    if (reason) {
      statusLine += ` (${reason})`;
    }
    const promiseLine = formattedPromise ? `\n📅 *موعد المحاولة القادمة:* ${formattedPromise}` : '';

    return `مرحباً ${order.customerName || 'عميلنا العزيز'} 👋،\n` +
      `تحديث جديد بخصوص طلبك رقم #${order.orderNumber || order.id} المشحون عبر *بوسطة*:\n\n` +
      `${statusLine}${promiseLine}\n` +
      `📋 *رقم البوليصة:* ${trackingNumber}\n` +
      `🔗 *رابط التتبع المباشر:*\n${trackingUrl}\n\n` +
      `نتمنى لك يوماً سعيداً من فريق *${storeName}*! ❤️`;
  },

  async simulateWebhook(params: any): Promise<{ success: boolean; error?: string; mappedStatus?: string; updatedOrders?: number; timestamp?: string }> {
    const res = await safeFetchJson('/api/webhooks/bosta/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params || {})
    }, 'تعذر محاكاة إشعار بوسطة');
    return res?.success
      ? res
      : { success: false, error: res?.error || 'تعذر محاكاة إشعار بوسطة' };
  }
};
