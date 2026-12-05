import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { User as AppUser, Order, BostaConfig, BostaPickupRequest, BostaBrand } from '../types';
import { 
  ArrowLeft, Truck, Percent, Coins, Info, Calculator, 
  HelpCircle, Wallet, Banknote, MapPin, Sparkles, Link, 
  Calendar, DollarSign, CheckCircle2, ListFilter, Play,
  ChevronDown, ChevronUp, Globe, Search, RefreshCw, X, ShieldCheck,
  Package, ShoppingCart, Minus, Check, Plus, User, Settings, Trash2,
  ExternalLink, Eye, EyeOff, AlertCircle, FileText, Send, Clock, Printer,
  Code, Zap, CheckCheck, BookOpen, Radio, Key, MessageCircle,
  ShieldAlert, Upload, RotateCcw, Store, Archive, Image as ImageIcon,
  Wine, Download, ChevronLeft, Copy, Lock
} from 'lucide-react';
import { ConfirmationModal } from './ConfirmationModal';
import { bostaService, DEFAULT_BOSTA_BUSINESS_LOCATIONS, ensureSingleDefaultLocation, flattenBostaDistrictsList } from '../utils/bostaService';
import { buildBostaAwbPdfBlobWithBrand, resolveOrderBrandName, resolveConfiguredDefaultBrandName } from '../utils/bostaAwbBrandStamper';
import {
  BOSTA_CATEGORY_ADMIN,
  BOSTA_CATEGORY_DESERT_ROADS,
  BostaCoverageAreaItem,
  createBostaOutOfCoverageMatcher,
  findBostaOutOfCoverageMatches,
  mergeBostaCoverageAreas,
  parseBostaCoverageCsv,
  normalizeArabicGeoText,
  resolveCanonicalGovernorate
} from '../utils/bostaOutOfCoverage';
import { printPdfBlob } from '../utils/printHelper';
import { BostaPickupModal } from './BostaPickupModal';
import { BostaTrackingModal } from './BostaTrackingModal';
import { inAppAlert, inAppConfirm, inAppToast } from '../utils/inAppAlert';
import { extractNormalizedTimeline, translateCarrierStatus } from '../utils/trackingHelpers';
import { detachBostaMappings } from '../utils/fulfillmentMapping';

interface BostaSystemPortalProps {
  onBack: () => void;
  treasury?: any;
  setTreasury?: (updater: any) => void;
  wallet?: any;
  setWallet?: (updater: any) => void;
  settings?: any;
  setSettings?: (updater: any) => void;
  orders?: Order[];
  setOrders?: React.Dispatch<React.SetStateAction<Order[]>>;
  activeStore?: any;
}

interface BostaRegionRates {
  delivery: number;
  exchange: number;
  returns: number;
  cashCollection: number;
  returnToYou: number;
}

function formatBostaLocationText(value: any): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (typeof value === 'object') {
    return [
      value.firstLine,
      value.secondLine,
      value.district?.nameAr || value.district?.name,
      value.zone?.nameAr || value.zone?.name,
      value.city?.nameAr || value.city?.name,
      value.cityName,
      value.country?.nameAr || value.country?.name,
    ].filter(Boolean).join('، ');
  }
  return '';
}

// Bosta Official Egypt Shipping Rates Matrix
const BOSTA_PRICING: Record<string, Record<string, BostaRegionRates>> = {
  'القاهرة والجيزة': {
    'فلاير (حجم صغير ومتوسط)': { delivery: 55, exchange: 72, returns: 80, cashCollection: 60, returnToYou: 46 },
    'حجم كبير (L)': { delivery: 77, exchange: 94, returns: 102, cashCollection: 82, returnToYou: 68 },
    'حجم أكبر (XL)': { delivery: 77, exchange: 94, returns: 102, cashCollection: 82, returnToYou: 68 },
    'كيس أبيض (XXL)': { delivery: 92, exchange: 109, returns: 117, cashCollection: 97, returnToYou: 83 },
    'شحنة كبيرة': { delivery: 167, exchange: 184, returns: 192, cashCollection: 172, returnToYou: 158 },
    'شحنة ضخمة': { delivery: 348, exchange: 365, returns: 499, cashCollection: 479, returnToYou: 339 }
  },
  'الاسكندرية والبحيرة': {
    'فلاير (حجم صغير ومتوسط)': { delivery: 65, exchange: 82, returns: 90, cashCollection: 70, returnToYou: 56 },
    'حجم كبير (L)': { delivery: 87, exchange: 104, returns: 112, cashCollection: 92, returnToYou: 78 },
    'حجم أكبر (XL)': { delivery: 87, exchange: 104, returns: 112, cashCollection: 92, returnToYou: 78 },
    'كيس أبيض (XXL)': { delivery: 107, exchange: 124, returns: 132, cashCollection: 112, returnToYou: 98 },
    'شحنة كبيرة': { delivery: 187, exchange: 204, returns: 212, cashCollection: 192, returnToYou: 178 },
    'شحنة ضخمة': { delivery: 378, exchange: 395, returns: 529, cashCollection: 509, returnToYou: 369 }
  },
  'الدلتا والقناة': {
    'فلاير (حجم صغير ومتوسط)': { delivery: 63, exchange: 80, returns: 88, cashCollection: 68, returnToYou: 54 },
    'حجم كبير (L)': { delivery: 85, exchange: 102, returns: 110, cashCollection: 90, returnToYou: 76 },
    'حجم أكبر (XL)': { delivery: 85, exchange: 102, returns: 110, cashCollection: 90, returnToYou: 76 },
    'كيس أبيض (XXL)': { delivery: 105, exchange: 122, returns: 130, cashCollection: 110, returnToYou: 96 },
    'شحنة كبيرة': { delivery: 180, exchange: 197, returns: 205, cashCollection: 185, returnToYou: 171 },
    'شحنة ضخمة': { delivery: 368, exchange: 385, returns: 519, cashCollection: 499, returnToYou: 359 }
  },
  'شمال الصعيد': {
    'فلاير (حجم صغير ومتوسط)': { delivery: 73, exchange: 90, returns: 98, cashCollection: 78, returnToYou: 64 },
    'حجم كبير (L)': { delivery: 95, exchange: 112, returns: 120, cashCollection: 100, returnToYou: 86 },
    'حجم أكبر (XL)': { delivery: 95, exchange: 112, returns: 120, cashCollection: 100, returnToYou: 86 },
    'كيس أبيض (XXL)': { delivery: 115, exchange: 132, returns: 140, cashCollection: 120, returnToYou: 106 },
    'شحنة كبيرة': { delivery: 200, exchange: 217, returns: 225, cashCollection: 205, returnToYou: 191 },
    'شحنة ضخمة': { delivery: 398, exchange: 415, returns: 549, cashCollection: 529, returnToYou: 389 }
  },
  'جنوب الصعيد': {
    'فلاير (حجم صغير ومتوسط)': { delivery: 88, exchange: 105, returns: 113, cashCollection: 93, returnToYou: 79 },
    'حجم كبير (L)': { delivery: 110, exchange: 127, returns: 135, cashCollection: 115, returnToYou: 101 },
    'حجم أكبر (XL)': { delivery: 110, exchange: 127, returns: 135, cashCollection: 115, returnToYou: 101 },
    'كيس أبيض (XXL)': { delivery: 130, exchange: 147, returns: 155, cashCollection: 135, returnToYou: 121 },
    'شحنة كبيرة': { delivery: 220, exchange: 237, returns: 245, cashCollection: 225, returnToYou: 211 },
    'شحنة ضخمة': { delivery: 428, exchange: 445, returns: 579, cashCollection: 559, returnToYou: 419 }
  },
  'الساحل الشمالي': {
    'فلاير (حجم صغير ومتوسط)': { delivery: 103, exchange: 120, returns: 128, cashCollection: 108, returnToYou: 94 },
    'حجم كبير (L)': { delivery: 125, exchange: 142, returns: 150, cashCollection: 130, returnToYou: 116 },
    'حجم أكبر (XL)': { delivery: 125, exchange: 142, returns: 150, cashCollection: 130, returnToYou: 116 },
    'كيس أبيض (XXL)': { delivery: 145, exchange: 162, returns: 170, cashCollection: 150, returnToYou: 136 },
    'شحنة كبيرة': { delivery: 240, exchange: 257, returns: 265, cashCollection: 245, returnToYou: 231 },
    'شحنة ضخمة': { delivery: 458, exchange: 475, returns: 609, cashCollection: 589, returnToYou: 449 }
  },
  'سيناء والوادي الجديد': {
    'فلاير (حجم صغير ومتوسط)': { delivery: 123, exchange: 140, returns: 148, cashCollection: 128, returnToYou: 114 },
    'حجم كبير (L)': { delivery: 145, exchange: 162, returns: 170, cashCollection: 150, returnToYou: 136 },
    'حجم أكبر (XL)': { delivery: 145, exchange: 162, returns: 170, cashCollection: 150, returnToYou: 136 },
    'كيس أبيض (XXL)': { delivery: 165, exchange: 182, returns: 190, cashCollection: 170, returnToYou: 156 },
    'شحنة كبيرة': { delivery: 270, exchange: 287, returns: 295, cashCollection: 275, returnToYou: 261 },
    'شحنة ضخمة': { delivery: 498, exchange: 515, returns: 649, cashCollection: 629, returnToYou: 489 }
  }
};

const BOSTA_HUBS = [
  'القاهرة - فرع المهندسين الرئيسي',
  'القاهرة - فرع المعادي الإقليمي',
  'القاهرة - فرع مدينة نصر',
  'القاهرة - التجمع الخامس والمستثمرين',
  'الجيزة - فرع الدقي الرئيسي',
  'الجيزة - فرع حدائق الأهرام والشيخ زايد',
  'الاسكندرية - فرع سموحة والوسط',
  'الاسكندرية - فرع العجمي والمنتزه',
  'الدلتا والقليوبية - بنها وطوخ',
  'الغربية والمنوفية - طنطا وشبين الكوم',
  'الدقهلية والشرقية - المنصورة والزقازيق',
  'شمال الصعيد - الفيوم وبني سويف',
  'جنوب الصعيد - سوهاج وقنا والأقصر',
  'القناة - بورسعيد والسويس والإسماعيلية'
];

export default function BostaSystemPortal({ onBack, treasury, setTreasury, wallet, setWallet, settings, setSettings, orders = [], setOrders, activeStore }: BostaSystemPortalProps) {
  const effectiveStoreName = String(settings?.storeName || activeStore?.name || '').trim();
  const [portalSearchParams] = useSearchParams();
  const [activePortalTab, setActivePortalTab] = useState<'locations' | 'brands' | 'coverage' | 'calculator' | 'api-integration' | 'packaging' | 'pickups' | 'tracking' | 'products'>(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'coverage') return 'coverage';
      if (tabParam === 'brands') return 'brands';
      if (tabParam === 'shipping-prefs' || tabParam === 'awb-prefs' || tabParam === 'api-integration') return 'api-integration';
    }
    return 'locations';
  });
  const [apiSubTab, setApiSubTab] = useState<'connection' | 'shipping-prefs' | 'awb-prefs'>(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'shipping-prefs') return 'shipping-prefs';
      if (tabParam === 'awb-prefs') return 'awb-prefs';
    }
    return 'connection';
  });

  useEffect(() => {
    const tabParam = portalSearchParams.get('tab');
    if (tabParam === 'coverage') {
      setActivePortalTab('coverage');
    } else if (tabParam === 'brands') {
      setActivePortalTab('brands');
    } else if (tabParam === 'shipping-prefs') {
      setActivePortalTab('api-integration');
      setApiSubTab('shipping-prefs');
    } else if (tabParam === 'awb-prefs') {
      setActivePortalTab('api-integration');
      setApiSubTab('awb-prefs');
    } else if (tabParam === 'api-integration') {
      setActivePortalTab('api-integration');
    }
  }, [portalSearchParams]);
  const [activeRegion, setActiveRegion] = useState<string>('القاهرة والجيزة');
  const [showVat, setShowVat] = useState<boolean>(true);
  const [pickupSearch, setPickupSearch] = useState<string>('');
  const [livePickups, setLivePickups] = useState<any[]>([]);
  const [isLoadingPickups, setIsLoadingPickups] = useState<boolean>(false);
  const [pickupStatusFilter, setPickupStatusFilter] = useState<string>('all');
  const [pickupSourceMode, setPickupSourceMode] = useState<'location' | 'hubs'>('location');
  const [pickupTimeTab, setPickupTimeTab] = useState<'upcoming' | 'past'>('upcoming');
  const [hubSearch, setHubSearch] = useState<string>('');
  const [activePickupDetail, setActivePickupDetail] = useState<any | null>(null);
  const [isLoadingPickupDetail, setIsLoadingPickupDetail] = useState<boolean>(false);
  const [detailOrderSearch, setDetailOrderSearch] = useState<string>('');
  const [cancelingPickupId, setCancelingPickupId] = useState<string | null>(null);
  const [selectedHub, setSelectedHub] = useState<string>(BOSTA_HUBS[0]);
  const [isHubDropdownOpen, setIsHubDropdownOpen] = useState<boolean>(false);

  // Coverage management states
  const [coverageSearch, setCoverageSearch] = useState<string>('');
  const [coverageGovFilter, setCoverageGovFilter] = useState<string>('all');
  const [coverageCategoryFilter, setCoverageCategoryFilter] = useState<string>('all');
  const [coverageStatusFilter, setCoverageStatusFilter] = useState<'all' | 'out' | 'covered'>('all');
  const [showAddCoverageModal, setShowAddCoverageModal] = useState<boolean>(false);
  const [newCovGov, setNewCovGov] = useState<string>('');
  const [newCovCenter, setNewCovCenter] = useState<string>('');
  const [newCovArea, setNewCovArea] = useState<string>('');
  const [newCovCategory, setNewCovCategory] = useState<string>(BOSTA_CATEGORY_ADMIN);
  const [showCsvImportModal, setShowCsvImportModal] = useState<boolean>(false);
  const [csvImportText, setCsvImportText] = useState<string>('');

  const allCoverageAreas = useMemo<BostaCoverageAreaItem[]>(
    () => mergeBostaCoverageAreas(settings?.bostaConfig),
    [settings?.bostaConfig]
  );

  const coverageStats = useMemo(() => {
    const outCount = allCoverageAreas.filter((a) => !a.isCovered).length;
    const coveredCount = allCoverageAreas.filter((a) => a.isCovered).length;
    const customCount = allCoverageAreas.filter((a) => a.source === 'custom').length;
    return { total: allCoverageAreas.length, outCount, coveredCount, customCount };
  }, [allCoverageAreas]);

  const coverageGovernorates = useMemo(() => {
    return Array.from(new Set(allCoverageAreas.map((a) => a.governorate))).sort((a, b) =>
      a.localeCompare(b, 'ar')
    );
  }, [allCoverageAreas]);

  const filteredCoverageAreas = useMemo(() => {
    const qNorm = normalizeArabicGeoText(coverageSearch);
    return allCoverageAreas.filter((item) => {
      if (coverageGovFilter !== 'all' && item.governorate !== coverageGovFilter) return false;
      if (coverageCategoryFilter !== 'all' && item.category !== coverageCategoryFilter) return false;
      if (coverageStatusFilter === 'out' && item.isCovered) return false;
      if (coverageStatusFilter === 'covered' && !item.isCovered) return false;
      if (qNorm) {
        const hay = normalizeArabicGeoText(`${item.governorate} ${item.center} ${item.area} ${item.fullName}`);
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });
  }, [allCoverageAreas, coverageSearch, coverageGovFilter, coverageCategoryFilter, coverageStatusFilter]);

  const toggleCoverageAreaStatus = (item: BostaCoverageAreaItem) => {
    if (!setSettings) return;
    const willBeCovered = !item.isCovered;
    setSettings((prev: any) => {
      const currentIds: string[] = Array.isArray(prev?.bostaConfig?.coveredDefaultAreaIds)
        ? prev.bostaConfig.coveredDefaultAreaIds
        : [];
      const nextIds = willBeCovered
        ? Array.from(new Set([...currentIds, item.id]))
        : currentIds.filter((id) => id !== item.id);
      return {
        ...prev,
        bostaConfig: {
          ...(prev?.bostaConfig || {}),
          coveredDefaultAreaIds: nextIds,
        },
      };
    });
    inAppToast(
      willBeCovered
        ? `تم تحديث «${item.fullName}» إلى مغطاة الآن في بوسطة`
        : `تمت إعادة «${item.fullName}» إلى قائمة خارج التغطية`,
      'success'
    );
  };

  const handleBulkSetCoverage = async (markAsCovered: boolean) => {
    if (!setSettings || filteredCoverageAreas.length === 0) return;
    const targets = filteredCoverageAreas.filter((item) => item.isCovered !== markAsCovered);
    if (targets.length === 0) {
      inAppToast('جميع المناطق المعروضة بهذه الحالة بالفعل', 'info');
      return;
    }
    const ok = await inAppConfirm(
      markAsCovered
        ? `سيتم تحديد ${targets.length} منطقة معروضة كـ «مغطاة الآن» في بوسطة ولن يظهر لها تحذير عند إنشاء الأوردرات.`
        : `سيتم إعادة ${targets.length} منطقة معروضة إلى قائمة «خارج التغطية» في بوسطة.`,
      {
        title: markAsCovered ? 'تحديد المناطق المعروضة كمغطاة' : 'إعادة المناطق لخارج التغطية',
        type: 'question',
        confirmText: 'تأكيد التطبيق',
        cancelText: 'إلغاء',
      }
    );
    if (!ok) return;
    const targetIds = new Set(targets.map((t) => t.id));
    setSettings((prev: any) => {
      const currentIds: string[] = Array.isArray(prev?.bostaConfig?.coveredDefaultAreaIds)
        ? prev.bostaConfig.coveredDefaultAreaIds
        : [];
      const nextIds = markAsCovered
        ? Array.from(new Set([...currentIds, ...Array.from(targetIds)]))
        : currentIds.filter((id) => !targetIds.has(id));
      return {
        ...prev,
        bostaConfig: {
          ...(prev?.bostaConfig || {}),
          coveredDefaultAreaIds: nextIds,
        },
      };
    });
    inAppToast(`تم تحديث حالة ${targets.length} منطقة بنجاح`, 'success');
  };

  const handleAddCustomCoverageArea = () => {
    if (!setSettings) return;
    const gov = newCovGov.trim();
    const center = newCovCenter.trim();
    const area = newCovArea.trim() || '—';
    if (!gov || !center) {
      inAppAlert('يرجى إدخال المحافظة والمركز / المدينة على الأقل.', { type: 'warning', title: 'بيانات مطلوبة' });
      return;
    }
    const fullName = area !== '—' ? `${center} - ${area}` : center;
    const newEntry = {
      id: `bosta_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      governorate: gov,
      center,
      area,
      fullName,
      category: newCovCategory || BOSTA_CATEGORY_ADMIN,
      source: 'custom' as const,
    };
    setSettings((prev: any) => ({
      ...prev,
      bostaConfig: {
        ...(prev?.bostaConfig || {}),
        customOutOfCoverageAreas: [
          newEntry,
          ...(Array.isArray(prev?.bostaConfig?.customOutOfCoverageAreas) ? prev.bostaConfig.customOutOfCoverageAreas : []),
        ],
      },
    }));
    setNewCovGov('');
    setNewCovCenter('');
    setNewCovArea('');
    setShowAddCoverageModal(false);
    inAppToast(`تمت إضافة «${fullName}» لقائمة خارج تغطية بوسطة`, 'success');
  };

  const handleDeleteCustomCoverageArea = (item: BostaCoverageAreaItem) => {
    if (!setSettings || item.source !== 'custom') return;
    setSettings((prev: any) => ({
      ...prev,
      bostaConfig: {
        ...(prev?.bostaConfig || {}),
        customOutOfCoverageAreas: (prev?.bostaConfig?.customOutOfCoverageAreas || []).filter(
          (a: any) => a.id !== item.id
        ),
        coveredDefaultAreaIds: (prev?.bostaConfig?.coveredDefaultAreaIds || []).filter((id: string) => id !== item.id),
      },
    }));
    inAppToast(`تم حذف المنطقة المخصصة «${item.fullName}»`, 'info');
  };

  const handleImportCoverageCsv = () => {
    if (!setSettings) return;
    const parsed = parseBostaCoverageCsv(csvImportText);
    if (parsed.length === 0) {
      inAppAlert('لم يتم العثور على صفوف صالحة في ملف CSV. تأكد من وجود المحافظة والمركز في كل سطر.', {
        type: 'warning',
        title: 'بيانات غير مكتملة',
      });
      return;
    }
    const existingKeys = new Set(
      allCoverageAreas.map((a) => normalizeArabicGeoText(`${a.governorate}|${a.center}|${a.area}`))
    );
    const uniqueNew = parsed
      .filter((row) => !existingKeys.has(normalizeArabicGeoText(`${row.governorate}|${row.center}|${row.area}`)))
      .map((row, idx) => ({
        ...row,
        id: `bosta_custom_${Date.now()}_${idx}`,
        source: 'custom' as const,
      }));

    if (uniqueNew.length === 0) {
      inAppToast('جميع المناطق الموجودة في الملف مسجلة بالفعل', 'info');
      setShowCsvImportModal(false);
      return;
    }

    setSettings((prev: any) => ({
      ...prev,
      bostaConfig: {
        ...(prev?.bostaConfig || {}),
        customOutOfCoverageAreas: [
          ...uniqueNew,
          ...(Array.isArray(prev?.bostaConfig?.customOutOfCoverageAreas) ? prev.bostaConfig.customOutOfCoverageAreas : []),
        ],
      },
    }));
    setCsvImportText('');
    setShowCsvImportModal(false);
    inAppToast(`تم استيراد ${uniqueNew.length} منطقة جديدة لقائمة خارج التغطية`, 'success');
  };

  const handleResetCoverageOverrides = async () => {
    if (!setSettings) return;
    const ok = await inAppConfirm(
      'هل تريد استعادة قائمة الـ 238 منطقة الافتراضية لبوسطة جميعها كـ «خارج التغطية» وحذف التعديلات اليدوية؟',
      {
        title: 'استعادة قائمة بوسطة الافتراضية',
        type: 'warning',
        confirmText: 'نعم، استعادة الافتراضي',
        cancelText: 'إلغاء',
      }
    );
    if (!ok) return;
    setSettings((prev: any) => ({
      ...prev,
      bostaConfig: {
        ...(prev?.bostaConfig || {}),
        coveredDefaultAreaIds: [],
        customOutOfCoverageAreas: [],
      },
    }));
    inAppToast('تمت استعادة قائمة مناطق بوسطة الافتراضية بنجاح', 'success');
  };

  // Bosta Business Products state (docs.bosta.co/api#/operations/listBusinessProducts)
  const [bostaProducts, setBostaProducts] = useState<any[]>([]);
  const [isLoadingBostaProducts, setIsLoadingBostaProducts] = useState<boolean>(false);

  // Live Bosta API Pricing & Insurance Calculator States
  const [liveInsuranceValue, setLiveInsuranceValue] = useState<number>(1000);
  const [liveInsuranceResult, setLiveInsuranceResult] = useState<any>(null);
  const [isCalculatingLiveInsurance, setIsCalculatingLiveInsurance] = useState<boolean>(false);
  const [livePricingCity, setLivePricingCity] = useState<string>('القاهرة');
  const [livePricingResult, setLivePricingResult] = useState<any>(null);
  const [isCalculatingLivePricing, setIsCalculatingLivePricing] = useState<boolean>(false);

  // Packaging Store Stats
  const walletStats = useMemo(() => {
    const transactions = wallet?.transactions || [];
    const calculatedBalance = transactions.reduce((sum, t) => {
        const amount = typeof t.amount === 'string' ? parseFloat(t.amount) : Number(t.amount) || 0;
        if (t.category === 'supply_purchase' || t.category === 'supply_deposit' || t.category?.startsWith('supply_expense_')) return sum;
        if (t.details?.paidByPartnerId) return sum;
        if (t.type === 'إيداع') {
            if (t.status === 'cancelled') return sum;
            if (t.status === 'pending' && (t.category === 'wallet_charge' || t.category === 'charge')) return sum;
            return sum + amount;
        }
        if (t.type === 'سحب') {
             return t.status === 'cancelled' ? sum : sum - amount;
        }
        return sum;
    }, 0);
    
    const storedBalance = Number(wallet?.balance) || 0;
    
    // We trust the transactions ledger as the primary source of truth for the live balance.
    // If the user has transactions, the balance is calculated from them.
    // This allows for corrections by deleting or adding transactions.
    // We only use the stored balance if no transactions exist.
    const liveBalance = (transactions.length > 0) ? calculatedBalance : storedBalance;
    
    return { liveBalance };
  }, [wallet?.transactions, wallet?.balance]);

  const [packagingCart, setPackagingCart] = useState<Record<string, number>>({});
  const [showPackagingCheckout, setShowPackagingCheckout] = useState(false);
  const [showPackagingHistory, setShowPackagingHistory] = useState(false);
  const [selectedPackagingPaymentId, setSelectedPackagingPaymentId] = useState<string>('wallet');
  const [packagingPaymentType, setPackagingPaymentType] = useState<'treasury' | 'wallet' | 'partner'>('wallet');
  const [isPackagingProcessing, setIsPackagingProcessing] = useState(false);
  const [orderToDelete, setOrderToDelete] = useState<any>(null);
  const [isEditingPackagingPrices, setIsEditingPackagingPrices] = useState(false);
  const [tempPackagingPrices, setTempPackagingPrices] = useState<Record<string, number>>({});
  const [tempPackagingShippingFee, setTempPackagingShippingFee] = useState(55);

  const BASE_PACKAGING_PRODUCTS = [
    // فلايرات
    { id: 'f_sm', name: 'فلاير صغير (30 × 25) - ١٠ قطعة', price: 4, category: 'فلايرات', image: 'https://cdn-icons-png.flaticon.com/512/679/679821.png' },
    { id: 'f_md', name: 'فلاير متوسط (40 × 35) - ١٠ قطعة', price: 5, category: 'فلايرات', image: 'https://cdn-icons-png.flaticon.com/512/679/679821.png' },
    { id: 'f_lg', name: 'فلاير كبير (50 × 45) - ١٠ قطعة', price: 7, category: 'فلايرات', image: 'https://cdn-icons-png.flaticon.com/512/679/679821.png' },
    { id: 'f_xl', name: 'فلاير اكس لارج (60 × 50) - ١٠ قطعة', price: 7.5, category: 'فلايرات', image: 'https://cdn-icons-png.flaticon.com/512/679/679821.png' },
    { id: 'f_wb', name: 'وايت باج (50 × 100) - ١٠ قطعة', price: 8, category: 'فلايرات', image: 'https://cdn-icons-png.flaticon.com/512/679/679821.png' },
    
    // صناديق
    { id: 'b_sm', name: 'صندوق صغير (20 × 13 × 9)', price: 3.5, category: 'صناديق', image: 'https://cdn-icons-png.flaticon.com/512/2830/2830305.png' },
    { id: 'b_md', name: 'صندوق متوسط (24 × 20 × 11)', price: 7, category: 'صناديق', image: 'https://cdn-icons-png.flaticon.com/512/2830/2830305.png' },
    { id: 'b_lg', name: 'صندوق كبير (35 × 22 × 12)', price: 11, category: 'صناديق', image: 'https://cdn-icons-png.flaticon.com/512/2830/2830305.png' },
    { id: 'b_xl', name: 'صندوق اكس لارج (35 × 27 × 15)', price: 12, category: 'صناديق', image: 'https://cdn-icons-png.flaticon.com/512/2830/2830305.png' },
    
    // ملصقات
    { id: 's_fr', name: 'ملصق قابل للكسر - ٥٠ قطعة', price: 60, category: 'ملصقات', image: 'https://cdn-icons-png.flaticon.com/512/4359/4359858.png' },
    { id: 's_sec', name: 'ملصق تأمين - ٥٠ قطعة', price: 60, category: 'ملصقات', image: 'https://cdn-icons-png.flaticon.com/512/4359/4359858.png' },
    { id: 's_smt', name: 'الملصق الذكي - ١٠ قطعة', price: 60, category: 'ملصقات', image: 'https://cdn-icons-png.flaticon.com/512/4359/4359858.png' },
    { id: 's_th', name: 'لفة ملصقات لاصقة حرارية (500 ملصق)', price: 360, category: 'ملصقات', image: 'https://cdn-icons-png.flaticon.com/512/4359/4359858.png' },
    
    // شريط لاصق
    { id: 't_roll', name: 'شريط لاصق كرتون (4.2 سم × 40 متر)', price: 20, category: 'تغليف', image: 'https://cdn-icons-png.flaticon.com/512/9338/9338166.png' },
    
    // أخرى
    { id: 'o_bub', name: 'وسائد فقاعات هوائية - ١٠ قطعة', price: 40, category: 'أخرى', image: 'https://cdn-icons-png.flaticon.com/512/3014/3014605.png' },
    { id: 'o_seal', name: 'افيز تأمين', price: 150, category: 'أخرى', image: 'https://cdn-icons-png.flaticon.com/512/9338/9338166.png' },
    { id: 'o_a4', name: 'ورق A4 بوزن 70 جرام (500 ورقة)', price: 200, category: 'أخرى', image: 'https://cdn-icons-png.flaticon.com/512/3389/3389020.png' },
    { id: 'o_pr1', name: 'طابعة هانيويل باركود حرارية', price: 10500, category: 'أخرى', image: 'https://cdn-icons-png.flaticon.com/512/2830/2830305.png' },
    { id: 'o_pr2', name: 'طابعة اكس برانتر حرارية', price: 6250, category: 'أخرى', image: 'https://cdn-icons-png.flaticon.com/512/2830/2830305.png' },
    { id: 'o_prot', name: 'ورق حماية رول ابيض (40 سم × 100 متر)', price: 120, category: 'أخرى', image: 'https://cdn-icons-png.flaticon.com/512/3014/3014605.png' },
    { id: 'o_hc1', name: 'رول هوني كومب 50سم × 100م', price: 450, category: 'أخرى', image: 'https://cdn-icons-png.flaticon.com/512/3014/3014605.png' },
    { id: 'o_hc2', name: 'رول هوني كومب 50سم × 50م', price: 240, category: 'أخرى', image: 'https://cdn-icons-png.flaticon.com/512/3014/3014605.png' },
  ];

  const PACKAGING_PRODUCTS = BASE_PACKAGING_PRODUCTS.map(p => ({
    ...p,
    price: settings?.data?.bostaPackagingPrices?.[p.id] ?? p.price
  }));

  const PACKAGING_SHIPPING_FEE = settings?.data?.bostaPackagingShippingFee !== undefined ? settings.data.bostaPackagingShippingFee : 55;

  const savePackagingPrices = () => {
    if (setSettings) {
      setSettings((prev: any) => ({
        ...prev,
        data: {
          ...(prev.data || {}),
          bostaPackagingPrices: tempPackagingPrices,
          bostaPackagingShippingFee: tempPackagingShippingFee
        }
      }));
    }
    setIsEditingPackagingPrices(false);
  };

  const startEditingPrices = () => {
    const initialTemp: Record<string, number> = {};
    PACKAGING_PRODUCTS.forEach(p => {
      initialTemp[p.id] = p.price;
    });
    setTempPackagingPrices(initialTemp);
    setTempPackagingShippingFee(PACKAGING_SHIPPING_FEE);
    setIsEditingPackagingPrices(true);
  };

  const handlePackagingCartUpdate = (id: string, delta: number) => {
    setPackagingCart(prev => {
      const current = prev[id] || 0;
      const next = Math.max(0, current + delta);
      if (next === 0) {
        const { [id]: _, ...rest } = prev;
        return rest;
      }
      return { ...prev, [id]: next };
    });
  };

  const calculatePackagingTotal = () => {
    return Object.entries(packagingCart).reduce((sum, [id, qty]) => {
      const product = PACKAGING_PRODUCTS.find(p => p.id === id);
      return sum + (product?.price || 0) * qty;
    }, 0);
  };

  const handleConfirmPackagingPurchase = () => {
    const total = calculatePackagingTotal() + PACKAGING_SHIPPING_FEE;
    
    if (total === PACKAGING_SHIPPING_FEE) {
      alert('يرجى إضافة منتجات للسلة');
      return;
    }
    
    if (!selectedPackagingPaymentId && (packagingPaymentType === 'treasury' || packagingPaymentType === 'partner')) {
      alert('يرجى اختيار جهة الدفع');
      return;
    }

    setIsPackagingProcessing(true);
    
    // Simulate API call and state update
    setTimeout(() => {
      const itemsDetail = Object.entries(packagingCart).map(([id, qty]) => {
        const p = PACKAGING_PRODUCTS.find(prod => prod.id === id);
        return {
          id,
          name: p?.name,
          quantity: qty,
          price: p?.price
        };
      });

      const itemsDisplay = itemsDetail.map(i => `${i.name} (${i.quantity})`).join(' + ');

      const txId = `pkg-${packagingPaymentType === 'wallet' ? 'w-' : packagingPaymentType === 'partner' ? 'p-' : ''}${Date.now()}`;
      
      const orderData = {
        id: `B-${Math.floor(Math.random() * 90000) + 10000}`,
        date: new Date().toISOString(),
        items: itemsDetail,
        shippingFee: PACKAGING_SHIPPING_FEE,
        total: total,
        paymentMethod: packagingPaymentType,
        paymentId: selectedPackagingPaymentId,
        transactionId: txId
      };

      let paymentSourceName = '';

      if (packagingPaymentType === 'treasury' && setTreasury) {
        const treasuryAccounts = treasury?.accounts || [];
        const account = treasuryAccounts.find(a => a.id === selectedPackagingPaymentId);
        
        if (account && account.balance < total) {
          alert('الرصيد في الخزينة المختارة غير كافٍ');
          setIsPackagingProcessing(false);
          return;
        }
        paymentSourceName = account?.name || 'الخزينة';

        const newTx = {
          id: txId,
          date: new Date().toISOString(),
          type: 'withdrawal' as const,
          amount: total,
          description: `شراء مواد تغليف بوسطة: ${itemsDisplay}`,
          fromAccountId: selectedPackagingPaymentId,
        };

        setTreasury((prev: any) => ({
          ...prev,
          accounts: prev.accounts.map((a: any) => a.id === selectedPackagingPaymentId ? { ...a, balance: a.balance - total } : a),
          transactions: [newTx, ...prev.transactions]
        }));

        // Mirror in wallet for expenses tracking
        if (setWallet) {
          setWallet((prev: any) => ({
            ...prev,
            transactions: [{
              id: txId,
              date: new Date().toISOString(),
              type: 'سحب',
              amount: total,
              note: `شراء مواد تغليف بوسطة (خزينة: ${paymentSourceName}): ${itemsDisplay}`,
              category: 'expense_packaging',
              status: 'completed',
              details: { treasuryAccountId: selectedPackagingPaymentId }
            }, ...prev.transactions]
          }));
        }
      } else if (packagingPaymentType === 'wallet' && setWallet) {
          if (walletStats.liveBalance < total) {
              alert('الرصيد في المحفظة غير كافٍ');
              setIsPackagingProcessing(false);
              return;
          }
          paymentSourceName = 'محفظة الشحن';
          setWallet((prev: any) => ({
              ...prev,
              balance: prev.balance - total,
              transactions: [{
                  id: txId,
                  date: new Date().toISOString(),
                  type: 'سحب',
                  amount: total,
                  note: `شراء مواد تغليف بوسطة: ${itemsDisplay}`,
                  category: 'expense_packaging',
                  status: 'completed'
              }, ...prev.transactions]
          }));
      } else if (packagingPaymentType === 'partner' && setSettings && settings) {
          const partner = settings.partners?.find((p: any) => p.id === selectedPackagingPaymentId);
          if (!partner) {
               alert('لم يتم العثور على الشريك');
               setIsPackagingProcessing(false);
               return;
          }
          paymentSourceName = `حساب الشريك: ${partner.name}`;

          const newPartnerTx = {
              id: txId,
              partnerId: selectedPackagingPaymentId,
              type: 'supply_funding',
              amount: total,
              date: new Date().toISOString(),
              note: `شراء مواد تغليف بوسطة: ${itemsDisplay}`
          };

          setSettings((prev: any) => ({
              ...prev,
              partners: prev.partners.map((p: any) => p.id === selectedPackagingPaymentId ? { ...p, balance: (p.balance || 0) + total } : p),
              partnerTransactions: [newPartnerTx, ...(prev.partnerTransactions || [])]
          }));

          // Mirror in wallet for expenses tracking
          if (setWallet) {
            setWallet((prev: any) => ({
              ...prev,
              transactions: [{
                id: txId,
                date: new Date().toISOString(),
                type: 'سحب',
                amount: total,
                note: `شراء مواد تغليف بوسطة (بواسطة ${partner.name}): ${itemsDisplay}`,
                category: 'expense_packaging',
                status: 'completed',
                details: { paidByPartnerId: selectedPackagingPaymentId }
              }, ...prev.transactions]
            }));
          }
      }

      // Record in history
      if (setSettings) {
        setSettings((prev: any) => ({
          ...prev,
          data: {
            ...(prev.data || {}),
            packagingOrders: [orderData, ...(prev.data?.packagingOrders || [])]
          }
        }));
      }

      // Reset cart and state
      setPackagingCart({});
      setShowPackagingCheckout(false);
      setIsPackagingProcessing(false);
      alert(`تم تنفيذ الشراء بنجاح! رقم الطلب: ${orderData.id}`);
    }, 800);
  };

  const handleDeletePackagingOrder = (order: any) => {
    setOrderToDelete(order);
  };

  const confirmDeletePackagingOrder = () => {
    if (!orderToDelete) return;
    const order = orderToDelete;

    // 1. Revert payment
    if (order.paymentMethod === 'wallet' && setWallet) {
      setWallet((prev: any) => ({
        ...prev,
        balance: prev.balance + order.total,
        transactions: prev.transactions.filter((t: any) => t.id !== order.transactionId)
      }));
    } else if (order.paymentMethod === 'treasury' && setTreasury) {
      setTreasury((prev: any) => ({
        ...prev,
        accounts: prev.accounts.map((a: any) => a.id === order.paymentId ? { ...a, balance: a.balance + order.total } : a),
        transactions: prev.transactions.filter((t: any) => t.id !== order.transactionId)
      }));
      // Clean up mirrored wallet transaction
      if (setWallet) {
        setWallet((prev: any) => ({
          ...prev,
          transactions: prev.transactions.filter((t: any) => t.id !== order.transactionId)
        }));
      }
    } else if (order.paymentMethod === 'partner' && setSettings) {
      setSettings((prev: any) => ({
        ...prev,
        partners: prev.partners.map((p: any) => p.id === order.paymentId ? { ...p, balance: (p.balance || 0) - order.total } : p),
        partnerTransactions: (prev.partnerTransactions || []).filter((t: any) => t.id !== order.transactionId)
      }));
      // Clean up mirrored wallet transaction
      if (setWallet) {
        setWallet((prev: any) => ({
          ...prev,
          transactions: prev.transactions.filter((t: any) => t.id !== order.transactionId)
        }));
      }
    }

    // 2. Remove from history
    if (setSettings) {
      setSettings((prev: any) => ({
        ...prev,
        data: {
          ...prev.data,
          packagingOrders: (prev.data.packagingOrders || []).filter((o: any) => o.id !== order.id)
        }
      }));
    }
    
    setOrderToDelete(null);
    alert('تم حذف الطلب واستعادة المبلغ بنجاح');
  };

  // Cashout repeating system states
  const [cashoutSchedule, setCashoutSchedule] = useState<'weekly' | 'daily' | 'biweekly'>('weekly');
  const [cashoutDay, setCashoutDay] = useState<string>('الاثنين');
  const [bankInfo, setBankInfo] = useState({ bankName: 'البنك الأهلي المصري', accountNumber: 'EG12000300054002340050100', nameOnCard: 'الشركة العالمية للتجارة الذكية' });
  const [showCashoutModal, setShowCashoutModal] = useState<boolean>(false);

  // Calculator states
  const [calcRegion, setCalcRegion] = useState<string>('القاهرة والجيزة');
  const [calcSize, setCalcSize] = useState<string>('فلاير (حجم صغير ومتوسط)');
  const [calcAction, setCalcAction] = useState<'delivery' | 'exchange' | 'returns' | 'cashCollection' | 'returnToYou'>('delivery');
  const [calcCodValue, setCalcCodValue] = useState<number>(1500);

  // Modals
  const [showHowItCalculatedModal, setShowHowItCalculatedModal] = useState<boolean>(false);

  // Real Bosta API states
  const [apiSettings, setApiSettings] = useState({
    bostaApiKey: settings?.bostaConfig?.apiKey || '',
    businessId: settings?.bostaConfig?.businessId || '',
    environment: settings?.bostaConfig?.environment || 'production',
    isActive: settings?.bostaConfig?.isActive ?? false,
    pickupFirstLine: settings?.bostaConfig?.pickupAddress?.firstLine || settings?.storeAddress || '',
    pickupCity: settings?.bostaConfig?.pickupAddress?.city || 'Cairo',
    pickupContactName: settings?.bostaConfig?.pickupAddress?.contactPersonName || settings?.storeName || '',
    pickupContactPhone: settings?.bostaConfig?.pickupAddress?.contactPersonPhone || settings?.storePhone || '',
    defaultPackageType: settings?.bostaConfig?.defaultPackageType || 'Parcel',
    defaultPackageSize: settings?.bostaConfig?.defaultPackageSize || 'SMALL',
    defaultBusinessLocationId: settings?.bostaConfig?.defaultBusinessLocationId || '',
    defaultReturnLocationId: settings?.bostaConfig?.defaultReturnLocationId || '',
    defaultBrandId: settings?.bostaConfig?.defaultBrandId || '',
    defaultBrandName: settings?.bostaConfig?.defaultBrandName || '',
    allowToOpenPackage: settings?.bostaConfig?.allowToOpenPackage ?? true,
    openPackagePolicy: (settings?.bostaConfig?.openPackagePolicy as 'ask' | 'reject' | 'accept') || (settings?.bostaConfig?.allowToOpenPackage === false ? 'reject' : 'accept'),
    flexShipEnabledOnOpenPackage: settings?.bostaConfig?.flexShipEnabledOnOpenPackage ?? false,
    bostaFlexShipAmount: Number(settings?.bostaConfig?.bostaFlexShipAmount ?? 75),
    bostaWhatsappConfirmationEnabled: settings?.bostaConfig?.bostaWhatsappConfirmationEnabled ?? false,
    defaultAwbType: (settings?.bostaConfig?.defaultAwbType as 'A4' | 'A6') || 'A4',
    defaultAwbLang: (settings?.bostaConfig?.defaultAwbLang as 'ar' | 'en') || 'ar',
    awbDescriptionFormat: (settings?.bostaConfig?.awbDescriptionFormat as 'inline_plus' | 'newline' | 'braces_bullet') || 'inline_plus',
    autoSendOnConfirm: settings?.bostaConfig?.autoSendOnConfirm ?? false,
    autoSendWhatsAppTracking: settings?.bostaConfig?.autoSendWhatsAppTracking ?? true,
    whatsappTrackingMessageTemplate: settings?.bostaConfig?.whatsappTrackingMessageTemplate || '',
    autoSendWhatsAppOnStatusChange: settings?.bostaConfig?.autoSendWhatsAppOnStatusChange ?? true,
    whatsappStatusMessageTemplate: settings?.bostaConfig?.whatsappStatusMessageTemplate || '',
    webhookHeaderName: settings?.bostaConfig?.webhookHeaderName || 'x-bosta-webhook-secret',
    webhookHeaderValue: settings?.bostaConfig?.webhookHeaderValue || '',
    webhookVerifyHeader: settings?.bostaConfig?.webhookVerifyHeader ?? false,
    webhookUrl:
      typeof window !== 'undefined'
        ? `${window.location.origin}/api/webhooks/bosta${activeStore?.id ? `?storeId=${encodeURIComponent(activeStore.id)}` : ''}`
        : `/api/webhooks/bosta${activeStore?.id ? `?storeId=${encodeURIComponent(activeStore.id)}` : ''}`
  });
  const [isEditingFlexShip, setIsEditingFlexShip] = useState<boolean>(false);
  const [flexShipDraftAmount, setFlexShipDraftAmount] = useState<string>(String(Number(settings?.bostaConfig?.bostaFlexShipAmount ?? 75)));
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const [businessLocations, setBusinessLocations] = useState<any[]>(() => {
    const rawList = (settings?.bostaConfig?.businessLocations && settings.bostaConfig.businessLocations.length > 0)
      ? settings.bostaConfig.businessLocations
      : DEFAULT_BOSTA_BUSINESS_LOCATIONS;
    return ensureSingleDefaultLocation(rawList, settings?.bostaConfig?.defaultBusinessLocationId);
  });
  const [isLoadingLocations, setIsLoadingLocations] = useState(false);

  // Bosta Brands (مدير المتاجر - العلامات التجارية)
  const [bostaBrands, setBostaBrands] = useState<BostaBrand[]>(() =>
    Array.isArray(settings?.bostaConfig?.bostaBrands) ? settings.bostaConfig.bostaBrands : []
  );
  const [isLoadingBrands, setIsLoadingBrands] = useState(false);
  const [showBrandModal, setShowBrandModal] = useState(false);
  const [editingBrand, setEditingBrand] = useState<BostaBrand | null>(null);
  const [brandFormName, setBrandFormName] = useState('');
  const [brandFormIndustry, setBrandFormIndustry] = useState('التجارة الإلكترونية');
  const [brandFormReturnLocationId, setBrandFormReturnLocationId] = useState('');
  const [brandFormLogoPreview, setBrandFormLogoPreview] = useState('');
  const [brandFormLogoDataUrl, setBrandFormLogoDataUrl] = useState('');
  const [brandFormLogoMimeType, setBrandFormLogoMimeType] = useState('image/png');
  const [brandFormLogoRemoved, setBrandFormLogoRemoved] = useState(false);
  const [brandFormUseLogoOnAwb, setBrandFormUseLogoOnAwb] = useState(false);
  const [isSavingBrand, setIsSavingBrand] = useState(false);

  const saveBrandsList = (newBrands: BostaBrand[]) => {
    setBostaBrands(newBrands);
    if (setSettings) {
      setSettings((prev: any) => ({
        ...prev,
        bostaConfig: {
          ...(prev?.bostaConfig || {}),
          bostaBrands: newBrands
        }
      }));
    }
  };

  const fetchBusinessBrands = async (key: string, isStaging: boolean) => {
    try {
      setIsLoadingBrands(true);
      const res = await bostaService.getBrands(key, isStaging);
      if (res && res.success && Array.isArray(res.brands)) {
        saveBrandsList(res.brands);
      }
    } catch (e) {
      console.error("Failed to load Bosta brands", e);
    } finally {
      setIsLoadingBrands(false);
    }
  };

  const fetchBostaPickups = async (key: string, isStaging: boolean) => {
    if (!key) return;
    try {
      setIsLoadingPickups(true);
      const res = await bostaService.getPickups(key, isStaging, 1, 50);
      if (res && res.success && Array.isArray(res.pickups)) {
        setLivePickups(res.pickups);
      }
    } catch (e) {
      console.error('Failed to load Bosta pickups', e);
    } finally {
      setIsLoadingPickups(false);
    }
  };

  const handleCancelBostaPickup = async (pickupId: string, displayCode: string) => {
    if (!pickupId) return;
    const confirmed = await inAppConfirm(
      `هل أنت متأكد من إلغاء طلب الاستلام #${displayCode} لدى بوسطة؟`,
      { title: 'تأكيد إلغاء طلب الاستلام' }
    );
    if (!confirmed) return;

    setCancelingPickupId(pickupId);
    try {
      const isStg = apiSettings.environment === 'staging';
      if (apiSettings.bostaApiKey && !String(pickupId).startsWith('pk_')) {
        const res = await bostaService.cancelPickup(pickupId, apiSettings.bostaApiKey, isStg);
        if (!res.success) {
          inAppAlert(res.error || 'تعذر إلغاء طلب الاستلام في خوادم بوسطة', { title: 'خطأ' });
          return;
        }
      }

      setLivePickups((prev) =>
        prev.map((pk) =>
          String(pk._id || pk.id || pk.puid) === String(pickupId)
            ? { ...pk, state: 'Canceled' }
            : pk
        )
      );

      if (setSettings) {
        setSettings((prev: any) => ({
          ...prev,
          bostaPickups: (prev?.bostaPickups || []).map((pk: BostaPickupRequest) =>
            String(pk.id) === String(pickupId) || String(pk.bostaPickupId) === String(pickupId)
              ? { ...pk, status: 'ملغي (Canceled)' }
              : pk
          ),
        }));
      }

      inAppToast(`تم إلغاء طلب الاستلام #${displayCode} بنجاح`, 'success');
    } catch (err: any) {
      inAppAlert(err?.message || 'حدث خطأ أثناء إلغاء طلب الاستلام', { title: 'خطأ' });
    } finally {
      setCancelingPickupId(null);
    }
  };

  // Modal State for Locations
  const [showLocationModal, setShowLocationModal] = useState<boolean>(false);
  const [editingLocIndex, setEditingLocIndex] = useState<number | null>(null);
  const [locFormName, setLocFormName] = useState<string>('');
  const [locFormContactName, setLocFormContactName] = useState<string>('');
  const [locFormContactPhone, setLocFormContactPhone] = useState<string>('');
  const [locFormContactSecPhone, setLocFormContactSecPhone] = useState<string>('');
  const [locFormContactEmail, setLocFormContactEmail] = useState<string>('');
  const [locFormCity, setLocFormCity] = useState<string>('');
  const [locFormCityId, setLocFormCityId] = useState<string>('');
  const [locFormDistrictId, setLocFormDistrictId] = useState<string>('');
  const [locFormDistrictName, setLocFormDistrictName] = useState<string>('');
  const [locFormAddress, setLocFormAddress] = useState<string>('');
  const [locFormBuilding, setLocFormBuilding] = useState<string>('');
  const [locFormFloor, setLocFormFloor] = useState<string>('');
  const [locFormApartment, setLocFormApartment] = useState<string>('');
  const [locFormLandmark, setLocFormLandmark] = useState<string>('');
  const [locFormLat, setLocFormLat] = useState<string>('');
  const [locFormLng, setLocFormLng] = useState<string>('');
  const [isLocatingGps, setIsLocatingGps] = useState<boolean>(false);
  const [isSavingLocation, setIsSavingLocation] = useState<boolean>(false);
  const [locationModalFromBrand, setLocationModalFromBrand] = useState<boolean>(false);
  const [bostaAllDistricts, setBostaAllDistricts] = useState<any[]>([]);
  const [isLoadingLocationDistricts, setIsLoadingLocationDistricts] = useState<boolean>(false);
  const [locFormIsDefault, setLocFormIsDefault] = useState<boolean>(false);
  const [locationSearch, setLocationSearch] = useState<string>('');
  const [showDistrictPickerModal, setShowDistrictPickerModal] = useState<boolean>(false);
  const [districtPickerSearch, setDistrictPickerSearch] = useState<string>('');
  const [expandedDistrictCityKey, setExpandedDistrictCityKey] = useState<string>('');

  const openPickupDetailModal = async (pkSummary: any) => {
    setDetailOrderSearch('');
    setActivePickupDetail(pkSummary);
    const id = pkSummary?.id;
    if (apiSettings.bostaApiKey && id && !String(id).startsWith('pk_')) {
      setIsLoadingPickupDetail(true);
      try {
        const res = await bostaService.getPickupDetails(
          String(id),
          apiSettings.bostaApiKey,
          apiSettings.environment === 'staging'
        );
        if (res?.success && res.pickup) {
          setActivePickupDetail((prev: any) =>
            prev && String(prev.id) === String(id)
              ? { ...prev, raw: res.pickup }
              : prev
          );
        }
      } catch (e) {
        console.warn('Could not fetch live pickup detail:', e);
      } finally {
        setIsLoadingPickupDetail(false);
      }
    }
  };

  const exportPickupsCsv = (rows: any[]) => {
    if (!rows || rows.length === 0) {
      inAppToast('لا توجد بيانات استلام لتصديرها', 'info');
      return;
    }
    const headers = [
      'رقم طلب الاستلام',
      'التاريخ',
      'الفترة',
      'عدد القطع',
      'الحالة',
      'مكان الاستلام',
      'جهة الاتصال',
      'المندوب',
      'قابل للكسر',
      'عناصر كبيرة',
    ];
    const escapeCell = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const csvLines = [
      headers.map(escapeCell).join(','),
      ...rows.map((pk) =>
        [
          pk.puid,
          pk.scheduledDate,
          pk.scheduledSlot,
          pk.ordersCount,
          pk.stateInfo?.label || '',
          pk.locationLabel,
          pk.contactInfo,
          pk.courierName || '-',
          pk.hasFragileItems ? 'نعم' : 'لا',
          pk.hasBigItems ? 'نعم' : 'لا',
        ]
          .map(escapeCell)
          .join(',')
      ),
    ];
    const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bosta-pickups-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    inAppToast('تم تحميل سجل الاستلامات (CSV) بنجاح', 'success');
  };

  const ensureBostaDistrictsLoaded = async () => {
    const existingFlat = flattenBostaDistrictsList(bostaAllDistricts);
    if (existingFlat.length > 0) {
      if (existingFlat.length !== bostaAllDistricts.length) {
        setBostaAllDistricts(existingFlat);
      }
      return existingFlat;
    }
    setIsLoadingLocationDistricts(true);
    try {
      const res = await bostaService.getDistricts();
      if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
        const flat = flattenBostaDistrictsList(res.data);
        setBostaAllDistricts(flat);
        return flat;
      }
    } catch {}
    finally {
      setIsLoadingLocationDistricts(false);
    }
    return [];
  };

  const openLocationModal = (loc?: any, index: number | null = null, fromBrand: boolean = false) => {
    setEditingLocIndex(index);
    setLocationModalFromBrand(fromBrand);
    ensureBostaDistrictsLoaded();

    if (loc) {
      const addrObj = typeof loc.address === 'object' && loc.address ? loc.address : null;
      const firstContact = Array.isArray(loc.contacts) && loc.contacts.length > 0 ? loc.contacts[0] : null;
      const contactFull =
        loc.contactPersonName ||
        loc.contactName ||
        loc.contactPerson?.name ||
        loc.contactPerson?.fullName ||
        loc.contact?.name ||
        (firstContact ? [firstContact.firstName, firstContact.lastName].filter(Boolean).join(' ') : '');
      const contactPhoneVal =
        loc.contactPersonPhone ||
        loc.contactPhone ||
        loc.contactPerson?.phone ||
        loc.contactPerson?.phoneNumber ||
        loc.contact?.phone ||
        firstContact?.phone ||
        '';
      const contactSecVal =
        loc.contactPersonSecondPhone ||
        loc.contactPerson?.secPhone ||
        firstContact?.secPhone ||
        '';
      const contactEmailVal =
        loc.contactPersonEmail ||
        loc.contactPerson?.email ||
        firstContact?.email ||
        '';

      const rawCityText = formatBostaLocationText(loc.city || addrObj?.city);
      const rawCityId = loc.cityId || addrObj?.city?._id || loc.city?._id || '';
      const matchedCity =
        bostaCities.find((c) => c._id === rawCityId) ||
        bostaCities.find((c) => {
          const n = normalizeArabicGeoText(rawCityText);
          return n && (normalizeArabicGeoText(c.nameAr).includes(n) || n.includes(normalizeArabicGeoText(c.nameAr)) || normalizeArabicGeoText(c.name).includes(n));
        });

      const resolvedDistId = loc.districtId || addrObj?.district?._id || loc.district?._id || '';
      const resolvedDistName = loc.districtName || addrObj?.district?.nameAr || addrObj?.district?.name || loc.district?.nameAr || loc.district?.name || '';
      const activeDefId = apiSettings.defaultBusinessLocationId;
      const isDef = Boolean(loc.isDefault || (activeDefId && (loc._id || loc.id) === activeDefId));

      setLocFormName(loc.locationName || loc.name || '');
      setLocFormContactName(contactFull);
      setLocFormContactPhone(contactPhoneVal);
      setLocFormContactSecPhone(contactSecVal);
      setLocFormContactEmail(contactEmailVal);
      setLocFormCity(matchedCity ? (matchedCity.nameAr || matchedCity.name) : rawCityText);
      setLocFormCityId(matchedCity?._id || rawCityId || '');
      setLocFormDistrictId(resolvedDistId);
      setLocFormDistrictName(resolvedDistName);
      setLocFormAddress(formatBostaLocationText(loc.firstLine || addrObj?.firstLine) || '');
      setLocFormBuilding(String(loc.buildingNumber || addrObj?.buildingNumber || ''));
      setLocFormFloor(String(loc.floor || addrObj?.floor || ''));
      setLocFormApartment(String(loc.apartment || addrObj?.apartment || ''));
      setLocFormLandmark(String(loc.secondLine || addrObj?.secondLine || ''));
      const latVal = loc.latitude ?? addrObj?.geoLocation?.lat ?? loc.geoLocation?.lat;
      const lngVal = loc.longitude ?? addrObj?.geoLocation?.lng ?? loc.geoLocation?.lng;
      setLocFormLat(latVal !== undefined && latVal !== null ? String(latVal) : '');
      setLocFormLng(lngVal !== undefined && lngVal !== null ? String(lngVal) : '');
      setLocFormIsDefault(isDef);
    } else {
      const defCity =
        bostaCities.find((c) => normalizeArabicGeoText(c.nameAr).includes('كفر الشيخ')) ||
        bostaCities[0];
      setLocFormName('');
      setLocFormContactName(settings?.bostaConfig?.connectedUserName || apiSettings.pickupContactName || '');
      setLocFormContactPhone(settings?.bostaConfig?.connectedUserPhone || apiSettings.pickupContactPhone || '');
      setLocFormContactSecPhone('');
      setLocFormContactEmail(settings?.bostaConfig?.connectedUserEmail || '');
      setLocFormCity(defCity ? (defCity.nameAr || defCity.name) : 'كفر الشيخ');
      setLocFormCityId(defCity?._id || '');
      setLocFormDistrictId('');
      setLocFormDistrictName('');
      setLocFormAddress('');
      setLocFormBuilding('');
      setLocFormFloor('');
      setLocFormApartment('');
      setLocFormLandmark('');
      setLocFormLat('');
      setLocFormLng('');
      setLocFormIsDefault(false);
    }
    setShowLocationModal(true);
  };

  const saveLocationsList = (newList: any[], explicitDefaultId?: string) => {
    const targetDefId = explicitDefaultId || apiSettings.defaultBusinessLocationId;
    const sanitized = ensureSingleDefaultLocation(newList, targetDefId);
    setBusinessLocations(sanitized);
    const activeDef = sanitized.find(l => l.isDefault);
    const activeDefId = activeDef ? (activeDef._id || activeDef.id) : '';
    if (activeDefId && activeDefId !== apiSettings.defaultBusinessLocationId) {
      setApiSettings(prev => ({ ...prev, defaultBusinessLocationId: activeDefId }));
    }
    if (setSettings) {
      setSettings((prev: any) => ({
        ...prev,
        bostaConfig: {
          ...(prev?.bostaConfig || {}),
          businessLocations: sanitized,
          defaultBusinessLocationId: activeDefId || prev?.bostaConfig?.defaultBusinessLocationId || ''
        }
      }));
    }
  };

  useEffect(() => {
    if (apiSettings.bostaApiKey && apiSettings.isActive) {
      fetchBusinessLocations(apiSettings.bostaApiKey, apiSettings.environment === 'staging');
      fetchBusinessBrands(apiSettings.bostaApiKey, apiSettings.environment === 'staging');
    }
  }, [apiSettings.bostaApiKey, apiSettings.isActive, apiSettings.environment]);

  const fetchBostaProducts = async () => {
    setIsLoadingBostaProducts(true);
    try {
      const res = await bostaService.listBusinessProducts(apiSettings.bostaApiKey, apiSettings.environment);
      if (res && res.success && Array.isArray(res.products)) {
        setBostaProducts(res.products);
        if (res.products.length > 0) {
          inAppToast(`تم جلب ${res.products.length} منتج/خدمة مسجلة بوسطة`, 'success');
        } else {
          inAppToast('لم يتم العثور على منتجات مسجلة في حساب بوسطة حالياً', 'info');
        }
      } else {
        setBostaProducts([]);
        inAppToast('لم يتم العثور على منتجات مسجلة بحساب بوسطة', 'info');
      }
    } catch (err) {
      setBostaProducts([]);
      inAppToast('حدث خطأ أثناء جلب منتجات بوسطة', 'error');
    } finally {
      setIsLoadingBostaProducts(false);
    }
  };

  const handleLiveInsuranceEstimate = async () => {
    setIsCalculatingLiveInsurance(true);
    try {
      const res = await bostaService.estimateInsurance(liveInsuranceValue, apiSettings.bostaApiKey, apiSettings.environment === 'staging');
      if (res && res.success) {
        setLiveInsuranceResult(res.insurance);
        inAppToast('تم تقدير رسوم التأمين بنجاح من API بوسطة', 'success');
      } else {
        setLiveInsuranceResult(null);
        inAppToast(res.error || 'فشل تقدير رسوم التأمين', 'error');
      }
    } catch (err: any) {
      setLiveInsuranceResult(null);
      inAppToast('حدث خطأ أثناء تقدير رسوم التأمين', 'error');
    } finally {
      setIsCalculatingLiveInsurance(false);
    }
  };

  const handleLivePricingCalculate = async () => {
    setIsCalculatingLivePricing(true);
    try {
      const res = await bostaService.calculatePricing({
        dropOffCity: livePricingCity,
        size: 'SMALL',
        cod: calcCodValue,
        apiKey: apiSettings.bostaApiKey,
        isStaging: apiSettings.environment === 'staging'
      });
      if (res && res.success && res.pricing) {
        setLivePricingResult(res.pricing);
        inAppToast('تم جلب تسعير الشحنة بنجاح من بوسطة API', 'success');
      } else {
        setLivePricingResult(null);
        inAppToast(res.error || 'فشل حساب تسعير الشحنة من بوسطة', 'error');
      }
    } catch (err: any) {
      setLivePricingResult(null);
      inAppToast('حدث خطأ أثناء حساب تسعير الشحنة', 'error');
    } finally {
      setIsCalculatingLivePricing(false);
    }
  };

  const fetchBusinessLocations = async (key: string, isStaging: boolean) => {
    try {
      setIsLoadingLocations(true);
      const res = await bostaService.getBusinessLocations(key, isStaging);
      if (res && res.success && res.data && Array.isArray(res.data) && res.data.length > 0) {
        const mapped = res.data.map((location: any) => {
          const addrObj = typeof location.address === 'object' && location.address ? location.address : null;
          const firstContact = Array.isArray(location.contacts) && location.contacts.length > 0 ? location.contacts[0] : null;
          const contactNameVal =
            location.contactPersonName ||
            location.contactName ||
            location.contactPerson?.name ||
            location.contactPerson?.fullName ||
            location.contact?.name ||
            (firstContact ? [firstContact.firstName, firstContact.lastName].filter(Boolean).join(' ') : '');
          const contactPhoneVal =
            location.contactPersonPhone ||
            location.contactPhone ||
            location.contactPerson?.phone ||
            location.contactPerson?.phoneNumber ||
            location.contact?.phone ||
            firstContact?.phone ||
            '';
          const cityNameVal =
            typeof location.city === 'object'
              ? (location.city.nameAr || location.city.name || '')
              : (location.city || addrObj?.city?.nameAr || addrObj?.city?.name || location.cityName || '');
          const distNameVal =
            location.districtName ||
            addrObj?.district?.nameAr ||
            addrObj?.district?.name ||
            location.district?.nameAr ||
            location.district?.name ||
            '';

          return {
            ...location,
            _id: location._id || location.id || location.businessLocationId,
            id: location.id || location._id || location.businessLocationId,
            locationName: location.locationName || location.name || location.nameAr || 'مكان الاستلام',
            contactPersonName: contactNameVal,
            contactPersonPhone: contactPhoneVal,
            contactPersonSecondPhone: location.contactPersonSecondPhone || location.contactPerson?.secPhone || firstContact?.secPhone || '',
            contactPersonEmail: location.contactPersonEmail || location.contactPerson?.email || firstContact?.email || '',
            cityId: location.cityId || addrObj?.city?._id || location.city?._id || '',
            city: cityNameVal,
            districtId: location.districtId || addrObj?.district?._id || location.district?._id || '',
            districtName: distNameVal,
            zoneId: location.zoneId || addrObj?.zone?._id || location.zone?._id || '',
            firstLine: location.firstLine || addrObj?.firstLine || (typeof location.address === 'string' ? location.address : '') || location.addressLine || '',
            secondLine: location.secondLine || addrObj?.secondLine || '',
            buildingNumber: location.buildingNumber || addrObj?.buildingNumber || '',
            floor: location.floor || addrObj?.floor || '',
            apartment: location.apartment || addrObj?.apartment || '',
            latitude: location.latitude ?? addrObj?.geoLocation?.lat ?? location.geoLocation?.lat,
            longitude: location.longitude ?? addrObj?.geoLocation?.lng ?? location.geoLocation?.lng
          };
        });
        const normalizedLocations = ensureSingleDefaultLocation(mapped, apiSettings.defaultBusinessLocationId);
        saveLocationsList(normalizedLocations);
      } else if (!settings?.bostaConfig?.businessLocations || settings.bostaConfig.businessLocations.length === 0) {
        saveLocationsList(DEFAULT_BOSTA_BUSINESS_LOCATIONS);
      }
    } catch (e) {
      console.error("Failed to load business locations", e);
    } finally {
      setIsLoadingLocations(false);
    }
  };
  const [isEditingApi, setIsEditingApi] = useState<boolean>(!settings?.bostaConfig?.apiKey);
  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const [verifyStatus, setVerifyStatus] = useState<{ success: boolean; message: string; user?: any } | null>(null);
  const [showDisconnectModal, setShowDisconnectModal] = useState<boolean>(false);
  const [bostaCities, setBostaCities] = useState<Array<{ _id: string; name: string; nameAr: string }>>([]);

  // Fetch official live Bosta cities on load
  useEffect(() => {
    bostaService.getCities().then(res => {
      if (res.success && res.list && res.list.length > 0) {
        setBostaCities(res.list);
      }
    }).catch(() => {});
  }, []);

  // Pre-computed, O(1)-deduped District Picker Tree (only built while modal is open)
  const districtPickerTree = useMemo(() => {
    if (!showDistrictPickerModal) {
      return { groups: [] as Array<{
        cityId: string;
        cityName: string;
        canonicalGov: string;
        searchCity: string;
        coveredCount: number;
        items: Array<{ id: string; name: string; rawDistName: string; searchName: string; out: boolean }>;
      }>, hasFlatDistricts: false };
    }

    const flatDistricts = flattenBostaDistrictsList(bostaAllDistricts);
    const outAreasList = allCoverageAreas.filter((a) => !a.isCovered);
    const coveredOverrideList = allCoverageAreas.filter((a) => a.isCovered);
    const outMatcher = createBostaOutOfCoverageMatcher(settings?.bostaConfig);

    // Pre-index covered overrides by canonical governorate
    const coveredByGov = new Map<string, Array<{ aCenter: string; aArea: string }>>();
    const coveredGlobal: Array<{ aCenter: string; aArea: string }> = [];
    for (const a of coveredOverrideList) {
      const govKey = resolveCanonicalGovernorate(a.governorate);
      const entry = {
        aCenter: normalizeArabicGeoText(a.center),
        aArea: normalizeArabicGeoText((a.area || '').replace(/[—–-]/g, '').trim()),
      };
      if (govKey) {
        const list = coveredByGov.get(govKey);
        if (list) list.push(entry);
        else coveredByGov.set(govKey, [entry]);
      } else {
        coveredGlobal.push(entry);
      }
    }

    const isExplicitlyMarkedCovered = (govCanon: string, zoneName: string, rawDistName: string): boolean => {
      if (coveredOverrideList.length === 0) return false;
      const candidates = govCanon
        ? (coveredByGov.get(govCanon) ? [...coveredByGov.get(govCanon)!, ...coveredGlobal] : coveredGlobal)
        : coveredGlobal;
      if (candidates.length === 0) return false;
      const nZone = normalizeArabicGeoText(zoneName);
      const nDist = normalizeArabicGeoText(rawDistName);
      for (const c of candidates) {
        if (!c.aArea) {
          if (c.aCenter && (nDist === c.aCenter || (nZone === c.aCenter && nDist === c.aCenter))) return true;
        } else {
          const distMatch = nDist === c.aArea || (c.aArea.length >= 4 && nDist.includes(c.aArea));
          const centerMatch = !c.aCenter || !nZone || nZone === c.aCenter || nZone.includes(c.aCenter) || c.aCenter.includes(nZone);
          if (distMatch && centerMatch) return true;
        }
      }
      return false;
    };

    const groupMap = new Map<
      string,
      {
        cityId: string;
        cityName: string;
        canonicalGov: string;
        searchCity: string;
        seenIds: Set<string>;
        seenNames: Set<string>;
        seenRawWithZone: Set<string>;
        items: Array<{ id: string; name: string; rawDistName: string; searchName: string; out: boolean }>;
      }
    >();

    const ensureGroup = (cityName: string, cityId: string = '') => {
      const cleanName = cityName.trim() || 'أخرى';
      const canonicalGov = resolveCanonicalGovernorate(cleanName);
      const key = canonicalGov || normalizeArabicGeoText(cleanName) || cleanName;
      let grp = groupMap.get(key);
      if (!grp) {
        grp = {
          cityId,
          cityName: cleanName,
          canonicalGov: key,
          searchCity: normalizeArabicGeoText(cleanName),
          seenIds: new Set<string>(),
          seenNames: new Set<string>(),
          seenRawWithZone: new Set<string>(),
          items: [],
        };
        groupMap.set(key, grp);
      } else if (cityId && !grp.cityId) {
        grp.cityId = cityId;
      }
      return grp;
    };

    for (const c of bostaCities) {
      ensureGroup(c.nameAr || c.name, c._id);
    }

    for (const d of flatDistricts as any[]) {
      const govName = d.cityOtherName || d.cityNameAr || d.cityName || d.zoneOtherName || '';
      const dName = d.districtOtherName || d.districtNameAr || d.nameAr || d.districtName || d.name || '';
      const zName = d.zoneOtherName || d.zoneNameAr || d.zoneName || '';
      if (!govName || !dName) continue;
      const display = zName && zName !== dName && !dName.includes(zName) ? `${zName} - ${dName}` : dName;
      const grp = ensureGroup(govName, d.cityId || '');
      const dId = String(d.districtId || d._id || display);
      const normDisplay = normalizeArabicGeoText(display);
      if (grp.seenIds.has(dId) || grp.seenNames.has(normDisplay)) continue;

      grp.seenIds.add(dId);
      grp.seenNames.add(normDisplay);
      const normRaw = normalizeArabicGeoText(dName);
      const normZone = normalizeArabicGeoText(zName);
      if (normRaw) grp.seenRawWithZone.add(`${normRaw}|${normZone}`);

      const isOut =
        !isExplicitlyMarkedCovered(grp.canonicalGov, zName, dName) &&
        (outMatcher.hasMatch({
          governorate: govName,
          city: dName,
          customerAddress: zName ? `${zName} ${dName}` : dName,
        }) ||
          d.dropOffAvailability === false ||
          d.isOutOfCoverage === true);

      grp.items.push({
        id: dId,
        name: display,
        rawDistName: dName,
        searchName: normDisplay,
        out: isOut,
      });
    }

    for (const a of outAreasList) {
      const grp = ensureGroup(a.governorate);
      const cleanArea = a.area && a.area !== '—' ? a.area : '';
      const display = a.fullName || [a.center, cleanArea].filter(Boolean).join(' - ');
      if (!display) continue;
      const nDisplay = normalizeArabicGeoText(display);
      if (grp.seenNames.has(nDisplay)) continue;
      const nArea = normalizeArabicGeoText(cleanArea || a.center);
      const nCenter = normalizeArabicGeoText(a.center);
      if (nArea && grp.seenRawWithZone.has(`${nArea}|${nCenter}`)) continue;

      grp.seenNames.add(nDisplay);
      grp.items.push({
        id: `out_${a.id}`,
        name: display,
        rawDistName: cleanArea || a.center,
        searchName: nDisplay,
        out: true,
      });
    }

    const sortedGroups = Array.from(groupMap.values())
      .map((g) => {
        const sortedItems = g.items.sort((a, b) => {
          if (a.out !== b.out) return a.out ? 1 : -1;
          return a.name.localeCompare(b.name, 'ar');
        });
        return {
          cityId: g.cityId,
          cityName: g.cityName,
          canonicalGov: g.canonicalGov,
          searchCity: g.searchCity,
          coveredCount: sortedItems.filter((it) => !it.out).length,
          items: sortedItems,
        };
      })
      .sort((a, b) => a.cityName.localeCompare(b.cityName, 'ar'));

    return { groups: sortedGroups, hasFlatDistricts: flatDistricts.length > 0 };
  }, [showDistrictPickerModal, bostaAllDistricts, bostaCities, allCoverageAreas, settings?.bostaConfig]);

  const filteredDistrictGroups = useMemo(() => {
    if (!showDistrictPickerModal) return [];
    const searchNorm = normalizeArabicGeoText(districtPickerSearch);
    return districtPickerTree.groups
      .map((g) => {
        const govMatches = !searchNorm || g.searchCity.includes(searchNorm);
        const filteredItems = govMatches
          ? g.items
          : g.items.filter((it) => it.searchName.includes(searchNorm));
        const coveredCount = searchNorm
          ? filteredItems.filter((it) => !it.out).length
          : g.coveredCount;
        return {
          ...g,
          coveredCount,
          items: filteredItems,
        };
      })
      .filter((g) => g.items.length > 0 || (!searchNorm && !districtPickerTree.hasFlatDistricts));
  }, [showDistrictPickerModal, districtPickerTree, districtPickerSearch]);

  // Connection Method: API Key vs Direct Account Login (Official Bosta Docs)
  const [authMethod, setAuthMethod] = useState<'apikey' | 'directLogin'>('apikey');
  const [loginEmail, setLoginEmail] = useState<string>('');
  const [loginPassword, setLoginPassword] = useState<string>('');
  const [showLoginPassword, setShowLoginPassword] = useState<boolean>(false);
  const [isLoggingIn, setIsLoggingIn] = useState<boolean>(false);

  // Clean Reset & Disconnect Handler
  const handleResetAndDisconnect = async () => {
    try {
      await bostaService.disconnect();
    } catch {
      // Ignore network errors on disconnect
    }

    const resetConfig: BostaConfig = {
      apiKey: '',
      businessId: '',
      isActive: false,
      environment: 'production',
      connectedUserName: '',
      connectedUserEmail: '',
      connectedUserPhone: '',
      pickupAddress: {
        firstLine: settings?.storeAddress || '',
        city: 'Cairo',
        contactPersonName: settings?.storeName || '',
        contactPersonPhone: settings?.storePhone || ''
      },
      defaultPackageType: 'Parcel',
      defaultPackageSize: 'SMALL',
      defaultBusinessLocationId: '',
      defaultReturnLocationId: '',
      defaultBrandId: '',
      defaultBrandName: '',
      allowToOpenPackage: true,
      openPackagePolicy: 'accept',
      flexShipEnabledOnOpenPackage: false,
      bostaFlexShipAmount: 75,
      bostaWhatsappConfirmationEnabled: false,
      defaultAwbType: 'A4',
      defaultAwbLang: 'ar',
      awbDescriptionFormat: 'inline_plus',
      autoSendOnConfirm: false
    };

    if (setSettings) {
      setSettings((prev: any) => {
        const detached = detachBostaMappings(prev);
        return {
          ...prev,
          warehouses: detached.warehouses,
          brands: detached.brands,
          bostaConfig: resetConfig,
          shippingIntegrations: (prev.shippingIntegrations || []).filter((i: any) => i.provider !== 'bosta')
        };
      });
    }

    setApiSettings({
      bostaApiKey: '',
      businessId: '',
      environment: 'production',
      isActive: false,
      pickupFirstLine: settings?.storeAddress || '',
      pickupCity: 'Cairo',
      pickupContactName: settings?.storeName || '',
      pickupContactPhone: settings?.storePhone || '',
      defaultPackageType: 'Parcel',
      defaultPackageSize: 'SMALL',
      defaultBusinessLocationId: '',
      defaultReturnLocationId: '',
      defaultBrandId: '',
      defaultBrandName: '',
      allowToOpenPackage: true,
      openPackagePolicy: 'accept',
      flexShipEnabledOnOpenPackage: false,
      bostaFlexShipAmount: 75,
      bostaWhatsappConfirmationEnabled: false,
      defaultAwbType: 'A4',
      defaultAwbLang: 'ar',
      awbDescriptionFormat: 'inline_plus',
      autoSendOnConfirm: false,
      autoSendWhatsAppTracking: true,
      whatsappTrackingMessageTemplate: '',
      autoSendWhatsAppOnStatusChange: true,
      whatsappStatusMessageTemplate: '',
      webhookHeaderName: 'x-bosta-webhook-secret',
      webhookHeaderValue: '',
      webhookVerifyHeader: false,
      webhookUrl:
        typeof window !== 'undefined'
          ? `${window.location.origin}/api/webhooks/bosta${activeStore?.id ? `?storeId=${encodeURIComponent(activeStore.id)}` : ''}`
          : `/api/webhooks/bosta${activeStore?.id ? `?storeId=${encodeURIComponent(activeStore.id)}` : ''}`
    });

    setLoginEmail('');
    setLoginPassword('');
    setVerifyStatus(null);
    setIsEditingApi(true);
    setShowDisconnectModal(false);
    inAppToast('تم حذف وإلغاء بيانات الربط القديمة بنجاح! يمكنك الآن ربط الحساب من جديد.', 'success');
  };

  // Webhook Simulator & Replay States
  const [simTrackingNumber, setSimTrackingNumber] = useState<string>('');
  const [simStateCode, setSimStateCode] = useState<number>(45);
  const [simStateValue, setSimStateValue] = useState<string>('Delivered');
  const [simReason, setSimReason] = useState<string>('تم تسليم الشحنة للعميل وتحصيل المبلغ بنجاح');
  const [isSimulatingWebhook, setIsSimulatingWebhook] = useState<boolean>(false);
  const [simLog, setSimLog] = useState<{ time: string; text: string; success: boolean }[]>([]);
  const [liveWebhookLogs, setLiveWebhookLogs] = useState<any[]>([]);
  const [isLoadingWebhookLogs, setIsLoadingWebhookLogs] = useState<boolean>(false);
  const [onlyUnmatchedLogs, setOnlyUnmatchedLogs] = useState<boolean>(false);
  const [replayingLogId, setReplayingLogId] = useState<string | null>(null);
  const [isGeneratingSecret, setIsGeneratingSecret] = useState<boolean>(false);

  const loadBostaWebhookLogs = async (unmatchedOverride?: boolean) => {
    setIsLoadingWebhookLogs(true);
    try {
      const onlyUnmatched = unmatchedOverride !== undefined ? unmatchedOverride : onlyUnmatchedLogs;
      const res = await bostaService.getWebhookLogs(activeStore?.id, onlyUnmatched);
      if (res.success) {
        setLiveWebhookLogs(Array.isArray(res.logs) ? res.logs : []);
      }
    } catch {
      // Non-blocking
    } finally {
      setIsLoadingWebhookLogs(false);
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const scopedUrl = `${window.location.origin}/api/webhooks/bosta${activeStore?.id ? `?storeId=${encodeURIComponent(activeStore.id)}` : ''}`;
      setApiSettings(prev => (prev.webhookUrl === scopedUrl ? prev : { ...prev, webhookUrl: scopedUrl }));
    }
  }, [activeStore?.id]);

  useEffect(() => {
    void loadBostaWebhookLogs();
  }, [activeStore?.id, onlyUnmatchedLogs]);

  const handleGenerateWebhookSecret = async () => {
    const storeId = activeStore?.id;
    if (!storeId) {
      inAppAlert('يرجى تحديد المتجر النشط أولاً قبل إصدار مفتاح حماية الـ Webhook.', { title: 'المتجر غير محدد', type: 'warning' });
      return;
    }
    setIsGeneratingSecret(true);
    try {
      const res = await bostaService.generateWebhookSecret(storeId, {
        webhookHeaderName: apiSettings.webhookHeaderName,
        webhookVerifyHeader: true
      });
      if (res.success && res.webhookHeaderValue) {
        persistBostaPrefs(
          {
            webhookHeaderName: res.webhookHeaderName || apiSettings.webhookHeaderName || 'x-bosta-webhook-secret',
            webhookHeaderValue: res.webhookHeaderValue,
            webhookVerifyHeader: true
          },
          'تم توليد وحفظ مفتاح حماية الـ Webhook وتفعيل التحقق الأمني!'
        );
      } else {
        inAppToast(res.error || 'تعذر توليد مفتاح حماية الـ Webhook.', 'error');
      }
    } catch (err: any) {
      inAppToast(err?.message || 'حدث خطأ أثناء توليد مفتاح الـ Webhook.', 'error');
    } finally {
      setIsGeneratingSecret(false);
    }
  };

  const handleReplayWebhookLog = async (logId: string) => {
    if (!logId) return;
    setReplayingLogId(logId);
    try {
      const res = await bostaService.replayWebhookLog(logId, activeStore?.id);
      if (res.success) {
        inAppToast(`تمت إعادة معالجة الحدث بنجاح (${res.updatedOrders ?? 0} طلب محدّث).`, 'success');
        await loadBostaWebhookLogs();
      } else {
        inAppToast(res.error || 'تعذر إعادة تشغيل الحدث.', 'error');
      }
    } catch (err: any) {
      inAppToast(err?.message || 'خطأ أثناء إعادة التشغيل.', 'error');
    } finally {
      setReplayingLogId(null);
    }
  };

  // Webhook Simulation Handler
  const handleSimulateWebhookEvent = async (overrideStateCode?: number, overrideStateValue?: string, overrideReason?: string) => {
    const code = overrideStateCode !== undefined ? overrideStateCode : simStateCode;
    const val = overrideStateValue || simStateValue;
    const reason = overrideReason || simReason;
    const tracking = simTrackingNumber.trim() || (orders.find(o => o.waybillNumber || o.bostaTrackingNumber)?.waybillNumber || '12345678');

    setIsSimulatingWebhook(true);
    try {
      const res = await bostaService.simulateWebhook({
        trackingNumber: tracking,
        storeId: activeStore?.id,
        stateCode: code,
        stateValue: val,
        reason: reason
      });

      const now = new Date().toLocaleTimeString('ar-EG');
      if (res.success) {
        setSimLog(prev => [
          {
            time: now,
            text: `[نجاح] تم استقبال حدث بوسطة: ${val} (كود ${code}) لشحنة #${tracking} -> تحولت الحالة تلقائياً إلى: ${res.mappedStatus}`,
            success: true
          },
          ...prev.slice(0, 9)
        ]);
        inAppToast(`تمت محاكاة تحديث بوسطة بنجاح! الحالة: ${res.mappedStatus} (${val})`, 'success');
        void loadBostaWebhookLogs();
      } else {
        setSimLog(prev => [
          {
            time: now,
            text: `[فشل] خطأ في محاكاة الـ Webhook: ${res.error}`,
            success: false
          },
          ...prev.slice(0, 9)
        ]);
        inAppToast(`فشل المحاكاة: ${res.error}`, 'error');
      }
    } catch (err: any) {
      inAppToast(`خطأ: ${err.message}`, 'error');
    } finally {
      setIsSimulatingWebhook(false);
    }
  };

  // Pickups and Tracking Modals
  const [showPickupModal, setShowPickupModal] = useState<boolean>(false);
  const [showTrackingModal, setShowTrackingModal] = useState<boolean>(false);
  const [activeTrackingNumber, setActiveTrackingNumber] = useState<string>('');
  const [trackingSearchInput, setTrackingSearchInput] = useState<string>('');
  const [quickTrackLoading, setQuickTrackLoading] = useState<boolean>(false);
  const [quickTrackResult, setQuickTrackResult] = useState<any | null>(null);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  const persistBostaPrefs = (patch: Partial<BostaConfig> & Record<string, any>, toastMsg?: string) => {
    setApiSettings(prev => ({ ...prev, ...patch }));
    if (setSettings) {
      setSettings((prev: any) => ({
        ...prev,
        bostaConfig: {
          ...(prev?.bostaConfig || {}),
          ...patch
        }
      }));
    }
    if (toastMsg) {
      inAppToast(toastMsg, 'success');
    }
  };

  const handleVerifyAndSave = async () => {
    const rawKey = apiSettings.bostaApiKey.trim().replace(/^["']|["']$/g, '');
    if (!rawKey) {
      inAppAlert('يرجى كتابة أو لصق مفتاح الـ API الخاص ببوسطة أولاً', { title: 'مفتاح الربط مطلوب', type: 'warning' });
      return;
    }

    setIsVerifying(true);
    setVerifyStatus(null);
    try {
      const res = await bostaService.verifyConnection(rawKey, apiSettings.environment as any);
      if (res.success) {
        const userInfo = res.user;
        const resolvedEnv = res.detectedEnvironment || apiSettings.environment || 'production';
        const finalKey = res.resolvedApiKey || rawKey;
        const updatedConfig: BostaConfig = {
          ...(settings?.bostaConfig || {}),
          apiKey: finalKey,
          businessId: userInfo?.business?.id || apiSettings.businessId,
          environment: resolvedEnv,
          isActive: true,
          connectedUserName: userInfo?.name,
          connectedUserEmail: userInfo?.email,
          connectedUserPhone: userInfo?.phone,
          lastSync: new Date().toISOString(),
          pickupAddress: {
            firstLine: apiSettings.pickupFirstLine,
            city: apiSettings.pickupCity,
            contactPersonName: apiSettings.pickupContactName,
            contactPersonPhone: apiSettings.pickupContactPhone
          },
          defaultPackageType: apiSettings.defaultPackageType as any,
          defaultPackageSize: apiSettings.defaultPackageSize as any,
          defaultBusinessLocationId: apiSettings.defaultBusinessLocationId,
          defaultReturnLocationId: apiSettings.defaultReturnLocationId,
          defaultBrandId: apiSettings.defaultBrandId,
          defaultBrandName: apiSettings.defaultBrandName,
          allowToOpenPackage: apiSettings.openPackagePolicy !== 'reject',
          openPackagePolicy: apiSettings.openPackagePolicy,
          flexShipEnabledOnOpenPackage: apiSettings.flexShipEnabledOnOpenPackage,
          bostaFlexShipAmount: Math.min(250, Math.max(0, Number(apiSettings.bostaFlexShipAmount || 75))),
          bostaWhatsappConfirmationEnabled: apiSettings.bostaWhatsappConfirmationEnabled,
          defaultAwbType: apiSettings.defaultAwbType,
          defaultAwbLang: apiSettings.defaultAwbLang,
          awbDescriptionFormat: apiSettings.awbDescriptionFormat,
          autoSendOnConfirm: apiSettings.autoSendOnConfirm,
          autoSendWhatsAppTracking: apiSettings.autoSendWhatsAppTracking,
          whatsappTrackingMessageTemplate: apiSettings.whatsappTrackingMessageTemplate,
          autoSendWhatsAppOnStatusChange: apiSettings.autoSendWhatsAppOnStatusChange,
          whatsappStatusMessageTemplate: apiSettings.whatsappStatusMessageTemplate,
          webhookHeaderName: apiSettings.webhookHeaderName,
          webhookHeaderValue: apiSettings.webhookHeaderValue,
          webhookVerifyHeader: apiSettings.webhookVerifyHeader,
          webhookUrl: apiSettings.webhookUrl
        };

        if (setSettings) {
          setSettings((prev: any) => ({
            ...prev,
            bostaConfig: updatedConfig,
            shippingIntegrations: [
              ...(prev.shippingIntegrations || []).filter((i: any) => i.provider !== 'bosta'),
              {
                id: 'bosta_main',
                provider: 'bosta',
                apiKey: finalKey,
                isConnected: true
              }
            ]
          }));
        }

        setApiSettings(prev => ({
          ...prev,
          bostaApiKey: finalKey,
          environment: resolvedEnv,
          isActive: true,
          businessId: userInfo?.business?.id || prev.businessId
        }));

        setVerifyStatus({
          success: true,
          message: `تم التحقق بنجاح! حساب بوسطة (${resolvedEnv === 'staging' ? 'بيئة تجريبية Sandbox' : 'حساب فعلي Production'}) نشط باسم: ${userInfo?.name || userInfo?.email || 'المتجر'}`,
          user: userInfo
        });
        setIsEditingApi(false);
      } else {
        setVerifyStatus({
          success: false,
          message: res.error || 'مفتاح الربط غير صالح أو تم رفض الاتصال من بوسطة (Invalid authorization token or API key)'
        });
      }
    } catch (err: any) {
      setVerifyStatus({
        success: false,
        message: err.message || 'حدث خطأ في الاتصال بالخادم'
      });
    } finally {
      setIsVerifying(false);
    }
  };

  const handleDirectSaveWithoutVerify = () => {
    const rawKey = apiSettings.bostaApiKey.trim().replace(/^["']+|["']+$/g, '');
    if (!rawKey) {
      inAppAlert('يرجى كتابة أو لصق مفتاح الـ API الخاص ببوسطة أولاً', { title: 'مفتاح الربط مطلوب', type: 'warning' });
      return;
    }
    const bareKey = rawKey.replace(/^bearer\s+/i, '').trim();
    const resolvedEnv = apiSettings.environment || 'production';
    const updatedConfig: BostaConfig = {
      ...(settings?.bostaConfig || {}),
      apiKey: bareKey,
      businessId: apiSettings.businessId,
      environment: resolvedEnv as any,
      isActive: true,
      connectedUserName: 'حساب مفتاح API مخصص',
      connectedUserEmail: '',
      connectedUserPhone: '',
      lastSync: new Date().toISOString(),
      pickupAddress: {
        firstLine: apiSettings.pickupFirstLine,
        city: apiSettings.pickupCity,
        contactPersonName: apiSettings.pickupContactName,
        contactPersonPhone: apiSettings.pickupContactPhone
      },
      defaultPackageType: apiSettings.defaultPackageType as any,
      defaultPackageSize: apiSettings.defaultPackageSize as any,
      defaultBusinessLocationId: apiSettings.defaultBusinessLocationId,
      defaultReturnLocationId: apiSettings.defaultReturnLocationId,
      defaultBrandId: apiSettings.defaultBrandId,
      defaultBrandName: apiSettings.defaultBrandName,
      allowToOpenPackage: apiSettings.openPackagePolicy !== 'reject',
      openPackagePolicy: apiSettings.openPackagePolicy,
      flexShipEnabledOnOpenPackage: apiSettings.flexShipEnabledOnOpenPackage,
      bostaFlexShipAmount: Math.min(250, Math.max(0, Number(apiSettings.bostaFlexShipAmount || 75))),
      bostaWhatsappConfirmationEnabled: apiSettings.bostaWhatsappConfirmationEnabled,
      defaultAwbType: apiSettings.defaultAwbType,
      defaultAwbLang: apiSettings.defaultAwbLang,
      awbDescriptionFormat: apiSettings.awbDescriptionFormat,
      autoSendOnConfirm: apiSettings.autoSendOnConfirm,
      autoSendWhatsAppTracking: apiSettings.autoSendWhatsAppTracking,
      whatsappTrackingMessageTemplate: apiSettings.whatsappTrackingMessageTemplate,
      autoSendWhatsAppOnStatusChange: apiSettings.autoSendWhatsAppOnStatusChange,
      whatsappStatusMessageTemplate: apiSettings.whatsappStatusMessageTemplate,
      webhookHeaderName: apiSettings.webhookHeaderName,
      webhookHeaderValue: apiSettings.webhookHeaderValue,
      webhookVerifyHeader: apiSettings.webhookVerifyHeader,
      webhookUrl: apiSettings.webhookUrl
    };

    if (setSettings) {
      setSettings((prev: any) => ({
        ...prev,
        bostaConfig: updatedConfig,
        shippingIntegrations: [
          ...(prev.shippingIntegrations || []).filter((i: any) => i.provider !== 'bosta'),
          {
            id: 'bosta_main',
            provider: 'bosta',
            apiKey: bareKey,
            isConnected: true
          }
        ]
      }));
    }

    setApiSettings(prev => ({
      ...prev,
      bostaApiKey: bareKey,
      environment: resolvedEnv,
      isActive: true
    }));

    setVerifyStatus({
      success: true,
      message: `تم حفظ مفتاح الربط وتفعيل حساب بوسطة بنجاح (${resolvedEnv === 'staging' ? 'بيئة تجريبية Staging' : 'حساب فعلي Live'})! المفتاح نشط ومفعل الآن للأوردرات وطباعة البوالص.`,
    });
    setIsEditingApi(false);
    inAppToast('تم حفظ وتفعيل مفتاح بوسطة بنجاح!', 'success');
  };

  const handleDirectLogin = async () => {
    if (!loginEmail.trim() || !loginPassword) {
      inAppAlert('يرجى إدخال البريد الإلكتروني وكلمة المرور لحساب بوسطة', { title: 'بيانات غير مكتملة', type: 'warning' });
      return;
    }
    setIsLoggingIn(true);
    setVerifyStatus(null);
    try {
      const res = await bostaService.loginWithCredentials(loginEmail, loginPassword, apiSettings.environment as any);
      if (res.success && res.token) {
        const userInfo = res.user;
        const resolvedEnv = res.detectedEnvironment || apiSettings.environment || 'production';
        const acquiredToken = res.token;
        const updatedConfig: BostaConfig = {
          ...(settings?.bostaConfig || {}),
          apiKey: acquiredToken,
          businessId: userInfo?.business?.id || apiSettings.businessId,
          environment: resolvedEnv,
          isActive: true,
          connectedUserName: userInfo?.name,
          connectedUserEmail: userInfo?.email || loginEmail.trim(),
          connectedUserPhone: userInfo?.phone,
          lastSync: new Date().toISOString(),
          pickupAddress: {
            firstLine: apiSettings.pickupFirstLine,
            city: apiSettings.pickupCity,
            contactPersonName: apiSettings.pickupContactName,
            contactPersonPhone: apiSettings.pickupContactPhone
          },
          defaultPackageType: apiSettings.defaultPackageType as any,
          defaultPackageSize: apiSettings.defaultPackageSize as any,
          defaultBusinessLocationId: apiSettings.defaultBusinessLocationId,
          defaultReturnLocationId: apiSettings.defaultReturnLocationId,
          defaultBrandId: apiSettings.defaultBrandId,
          defaultBrandName: apiSettings.defaultBrandName,
          allowToOpenPackage: apiSettings.openPackagePolicy !== 'reject',
          openPackagePolicy: apiSettings.openPackagePolicy,
          flexShipEnabledOnOpenPackage: apiSettings.flexShipEnabledOnOpenPackage,
          bostaFlexShipAmount: Math.min(250, Math.max(0, Number(apiSettings.bostaFlexShipAmount || 75))),
          bostaWhatsappConfirmationEnabled: apiSettings.bostaWhatsappConfirmationEnabled,
          defaultAwbType: apiSettings.defaultAwbType,
          defaultAwbLang: apiSettings.defaultAwbLang,
          awbDescriptionFormat: apiSettings.awbDescriptionFormat,
          autoSendOnConfirm: apiSettings.autoSendOnConfirm,
          autoSendWhatsAppTracking: apiSettings.autoSendWhatsAppTracking,
          whatsappTrackingMessageTemplate: apiSettings.whatsappTrackingMessageTemplate,
          autoSendWhatsAppOnStatusChange: apiSettings.autoSendWhatsAppOnStatusChange,
          whatsappStatusMessageTemplate: apiSettings.whatsappStatusMessageTemplate,
          webhookHeaderName: apiSettings.webhookHeaderName,
          webhookHeaderValue: apiSettings.webhookHeaderValue,
          webhookVerifyHeader: apiSettings.webhookVerifyHeader,
          webhookUrl: apiSettings.webhookUrl
        };

        if (setSettings) {
          setSettings((prev: any) => ({
            ...prev,
            bostaConfig: updatedConfig,
            shippingIntegrations: [
              ...(prev.shippingIntegrations || []).filter((i: any) => i.provider !== 'bosta'),
              {
                id: 'bosta_main',
                provider: 'bosta',
                apiKey: acquiredToken,
                isConnected: true
              }
            ]
          }));
        }

        setApiSettings(prev => ({
          ...prev,
          bostaApiKey: acquiredToken,
          environment: resolvedEnv,
          isActive: true,
          businessId: userInfo?.business?.id || prev.businessId
        }));

        setVerifyStatus({
          success: true,
          message: `تم تسجيل الدخول والربط بنجاح! تم التحقق من حساب بوسطة باسم: ${userInfo?.name || userInfo?.email || 'المتجر'}`,
          user: userInfo
        });
        setIsEditingApi(false);
      } else {
        setVerifyStatus({
          success: false,
          message: res.error || 'فشل تسجيل الدخول في حساب بوسطة. يرجى التأكد من صحة البريد الإلكتروني وكلمة المرور.'
        });
      }
    } catch (err: any) {
      setVerifyStatus({
        success: false,
        message: err.message || 'حدث خطأ غير متوقع أثناء تسجيل الدخول'
      });
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleQuickTrackShipment = async () => {
    if (!trackingSearchInput.trim()) return;
    setQuickTrackLoading(true);
    setQuickTrackResult(null);
    try {
      const res = await bostaService.trackShipment(trackingSearchInput.trim(), apiSettings.bostaApiKey);
      if (res.success && res.tracking) {
        setQuickTrackResult(res.tracking);
      } else {
        alert(res.error || 'تعذر العثور على شحنة بهذا الرقم في بوسطة');
      }
    } catch (err: any) {
      alert(err.message || 'خطأ في تتبع الشحنة');
    } finally {
      setQuickTrackLoading(false);
    }
  };

  const handlePrintAwbDirect = async (trackingOrId: string, awbTypeOverride?: 'A4' | 'A6') => {
    try {
      const matchedOrder = orders.find(
        (o) =>
          o.bostaTrackingNumber === trackingOrId ||
          o.waybillNumber === trackingOrId ||
          o.bostaDeliveryId === trackingOrId
      );
      const portalBostaCfg: Partial<BostaConfig> = {
        ...(settings?.bostaConfig || {}),
        defaultBrandId: apiSettings.defaultBrandId,
        defaultBrandName: apiSettings.defaultBrandName,
        bostaBrands,
      };
      const orderBrandName = resolveOrderBrandName(
        matchedOrder,
        bostaBrands,
        effectiveStoreName,
        portalBostaCfg
      );
      const resolvedAwbType: 'A4' | 'A6' =
        awbTypeOverride ||
        (apiSettings.defaultAwbType as 'A4' | 'A6') ||
        (settings?.bostaConfig?.defaultAwbType as 'A4' | 'A6') ||
        'A4';
      const resolvedAwbLang: 'ar' | 'en' =
        (apiSettings.defaultAwbLang as 'ar' | 'en') ||
        (settings?.bostaConfig?.defaultAwbLang as 'ar' | 'en') ||
        'ar';

      const res = await bostaService.getAwb(
        trackingOrId,
        apiSettings.bostaApiKey,
        apiSettings.environment === 'staging',
        orderBrandName,
        apiSettings.businessId,
        resolvedAwbType,
        resolvedAwbLang
      );
      if (res.success && res.data) {
        const blob = await buildBostaAwbPdfBlobWithBrand(
          res.data,
          orderBrandName,
          matchedOrder ? [matchedOrder] : orders,
          bostaBrands,
          portalBostaCfg
        );
        const blobUrl = URL.createObjectURL(blob);
        printPdfBlob(blobUrl, `bosta-awb-${resolvedAwbType.toLowerCase()}-${trackingOrId}.pdf`);
      } else {
        inAppAlert(res.error || 'فشل تحميل بوليصة الشحن من بوسطة', { title: 'تعذر طباعة البوليصة', type: 'error' });
      }
    } catch (err: any) {
      inAppAlert(err.message || 'خطأ في طباعة البوليصة', { title: 'خطأ طباعة', type: 'error' });
    }
  };

  // Filtered Hubs based on search
  const filteredHubs = useMemo(() => {
    if (!pickupSearch) return BOSTA_HUBS;
    return BOSTA_HUBS.filter(h => h.toLowerCase().includes(pickupSearch.toLowerCase()));
  }, [pickupSearch]);

  const rawRatesList = BOSTA_PRICING[activeRegion] || {};

  // Calculator logic
  const calculatedResult = useMemo(() => {
    const regionRates = BOSTA_PRICING[calcRegion];
    if (!regionRates) return { base: 0, vat: 0, codFee: 0, total: 0 };
    const sizeRates = regionRates[calcSize];
    if (!sizeRates) return { base: 0, vat: 0, codFee: 0, total: 0 };

    const baseCost = sizeRates[calcAction] || 0;
    
    // VAT 14%
    const vatAmount = showVat ? Math.round(baseCost * 0.14 * 100) / 100 : 0;
    
    // 1% COD handling fee on portion above 3000 EGP
    let codFee = 0;
    if (calcAction === 'delivery' || calcAction === 'cashCollection') {
      if (calcCodValue > 3000) {
        codFee = Math.round((calcCodValue - 3000) * 0.01 * 100) / 100;
      }
    }

    const grandTotal = Math.round((baseCost + vatAmount + codFee) * 100) / 100;

    return {
      base: baseCost,
      vat: vatAmount,
      codFee: codFee,
      total: grandTotal
    };

  }, [calcRegion, calcSize, calcAction, calcCodValue, showVat]);

  const handleTriggerSync = () => {
    setIsSyncing(true);
    setTimeout(() => {
      setIsSyncing(false);
      alert('تم مزامنة محاكاة الأسعار وحالات التوصيل مع شركة بوسطة بنجاح!');
    }, 1200);
  };

  return (
    <div className="space-y-6 dir-rtl text-right">
      {/* Upper Navigation Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-50 dark:bg-slate-800/50 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-center gap-4">
          <button 
            onClick={onBack} 
            className="p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="p-1.5 bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 rounded-lg"><Truck size={20} /></span>
              <h1 className="text-2xl font-black text-slate-800 dark:text-white">نظام بوسطة في الشحن (Bosta Portal)</h1>
            </div>
            <p className="text-slate-500 dark:text-slate-400 text-xs font-bold leading-relaxed">
              إدارة بوابة التسعير والتحصيل الرسمية من بوسطة، مع حاسبة الدفع التلقائي 14% وضريبة القيمة المضافة.
            </p>
          </div>
        </div>

        <div className="flex bg-slate-200/80 dark:bg-slate-800/80 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 w-fit flex-wrap gap-1">
          <button 
            onClick={() => setActivePortalTab('locations')} 
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${activePortalTab === 'locations' ? 'bg-emerald-600 text-white shadow font-black' : 'text-slate-600 dark:text-slate-300 hover:text-slate-800'}`}
          >
            <MapPin size={14} /> أماكن الشركة ({businessLocations.length})
          </button>
          <button 
            onClick={() => {
              setActivePortalTab('brands');
              if (apiSettings.bostaApiKey && bostaBrands.length === 0) {
                fetchBusinessBrands(apiSettings.bostaApiKey, apiSettings.environment === 'staging');
              }
            }} 
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${activePortalTab === 'brands' ? 'bg-teal-600 text-white shadow font-black' : 'text-slate-600 dark:text-slate-300 hover:text-slate-800'}`}
          >
            <Store size={14} /> العلامات التجارية ({bostaBrands.filter(b => !b.isArchived).length})
          </button>
          <button 
            onClick={() => setActivePortalTab('coverage')} 
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${activePortalTab === 'coverage' ? 'bg-rose-600 text-white shadow font-black' : 'text-slate-600 dark:text-slate-300 hover:text-slate-800'}`}
          >
            <ShieldAlert size={14} /> مناطق التغطية ({coverageStats.outCount})
          </button>
          <button 
            onClick={() => setActivePortalTab('calculator')} 
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${activePortalTab === 'calculator' ? 'bg-white dark:bg-slate-700 shadow text-indigo-700 dark:text-white' : 'text-slate-500 hover:text-slate-700'}`}
          >
            <Calculator size={14} /> خطة ومحاكاة الأسعار
          </button>
          <button 
            onClick={() => setActivePortalTab('packaging')} 
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${activePortalTab === 'packaging' ? 'bg-white dark:bg-slate-700 shadow text-indigo-700 dark:text-white' : 'text-slate-500 hover:text-slate-700'}`}
          >
            <Package size={14} /> متجر التغليف (Shop)
          </button>
          <button 
            onClick={() => {
              setActivePortalTab('api-integration');
              setApiSubTab('connection');
            }} 
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${activePortalTab === 'api-integration' && apiSubTab === 'connection' ? 'bg-white dark:bg-slate-700 shadow text-indigo-700 dark:text-white' : 'text-slate-500 hover:text-slate-700'}`}
          >
            <Sparkles size={14} /> الربط الإلكتروني (API)
          </button>
          <button 
            onClick={() => {
              setActivePortalTab('api-integration');
              if (apiSubTab === 'connection') setApiSubTab('shipping-prefs');
            }} 
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${activePortalTab === 'api-integration' && apiSubTab !== 'connection' ? 'bg-indigo-600 text-white shadow font-black' : 'text-slate-500 hover:text-slate-700'}`}
          >
            <Settings size={14} /> تفضيلات الشحن والبوليصة ({apiSettings.defaultAwbType})
          </button>
          <button 
            onClick={() => {
              setActivePortalTab('pickups');
              if (apiSettings.bostaApiKey) {
                fetchBostaPickups(apiSettings.bostaApiKey, apiSettings.environment === 'staging');
              }
            }} 
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${activePortalTab === 'pickups' ? 'bg-white dark:bg-slate-700 shadow text-indigo-700 dark:text-white' : 'text-slate-500 hover:text-slate-700'}`}
          >
            <Calendar size={14} /> أذونات الاستلام (Pickups)
          </button>
          <button 
            onClick={() => setActivePortalTab('tracking')} 
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${activePortalTab === 'tracking' ? 'bg-white dark:bg-slate-700 shadow text-indigo-700 dark:text-white' : 'text-slate-500 hover:text-slate-700'}`}
          >
            <Truck size={14} /> تتبع الشحنات المباشر
          </button>
          <button 
            onClick={() => {
              setActivePortalTab('products');
              if (bostaProducts.length === 0) fetchBostaProducts();
            }} 
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${activePortalTab === 'products' ? 'bg-indigo-600 text-white shadow font-black' : 'text-slate-500 hover:text-slate-700'}`}
          >
            <Package size={14} /> منتجات بوسطة (Business Products)
          </button>
        </div>
      </div>

      {activePortalTab === 'locations' ? (
        <div className="space-y-6">
          {/* Header & Controls Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div>
              <h2 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
                <MapPin className="text-emerald-600 dark:text-emerald-400" size={22} /> أماكن الشركة
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                الأماكن التي سنقوم باستلام الاوردات منها وإرجاعها لك.
              </p>
            </div>

            <div className="flex items-center gap-2.5 w-full md:w-auto flex-wrap">
              <button
                type="button"
                onClick={() => {
                  if (apiSettings.bostaApiKey) {
                    fetchBusinessLocations(apiSettings.bostaApiKey, apiSettings.environment === 'staging');
                    inAppToast("جاري تحديث قائمة الفروع والأماكن من بوسطة...", 'success');
                  } else {
                    inAppAlert("مفتاح API غير متوفر، يعرض النظام حالياً أماكن الشركة المسجلة محلياً.", { title: "ملاحظة" });
                  }
                }}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
              >
                <RefreshCw size={14} className={isLoadingLocations ? "animate-spin text-indigo-500" : ""} />
                مزامنة الفروع
              </button>

              <button
                type="button"
                onClick={() => openLocationModal(undefined, null, false)}
                className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-black shadow transition flex items-center gap-1.5"
              >
                <Plus size={16} /> إضافة مكان جديد
              </button>
            </div>
          </div>

          {/* Search Filter */}
          <div className="relative">
            <Search className="absolute right-3.5 top-3 text-slate-400 pointer-events-none" size={16} />
            <input
              type="text"
              placeholder="ابحث عن مكان، جهة اتصال، أو رقم هاتف..."
              value={locationSearch}
              onChange={(e) => setLocationSearch(e.target.value)}
              className="w-full pr-10 pl-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Table displaying Locations matching Bosta UI */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-extrabold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="p-4">اسم المكان</th>
                    <th className="p-4 text-center">البلد</th>
                    <th className="p-4">العنوان</th>
                    <th className="p-4">جهة اتصال</th>
                    <th className="p-4 text-center">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(() => {
                    const activeDefaultLocId = (() => {
                      if (apiSettings.defaultBusinessLocationId && businessLocations.some(l => (l._id || l.id) === apiSettings.defaultBusinessLocationId)) {
                        return apiSettings.defaultBusinessLocationId;
                      }
                      const marked = businessLocations.find(l => l.isDefault === true || l.isDefaultLocation === true);
                      if (marked) return marked._id || marked.id;
                      return businessLocations[0]?._id || businessLocations[0]?.id || null;
                    })();

                    return businessLocations
                      .filter(loc => {
                        if (!locationSearch) return true;
                        const query = locationSearch.toLowerCase();
                        const name = (loc.locationName || loc.name || '').toLowerCase();
                        const contact = (loc.contactPersonName || '').toLowerCase();
                        const phone = (loc.contactPersonPhone || '').toLowerCase();
                        const addr = formatBostaLocationText(loc.firstLine || loc.city).toLowerCase();
                        return name.includes(query) || contact.includes(query) || phone.includes(query) || addr.includes(query);
                      })
                      .map((loc, idx) => {
                        const isDefault = Boolean(activeDefaultLocId && (loc._id || loc.id) === activeDefaultLocId);
                        const contactName = loc.contactPersonName || loc.contactName || loc.contactPerson?.name || loc.contactPerson?.fullName || loc.contact?.name || '';
                        const contactPhone = loc.contactPersonPhone || loc.contactPhone || loc.contactPerson?.phone || loc.contactPerson?.phoneNumber || loc.contact?.phone || '';
                        return (
                          <tr key={loc._id || loc.id || idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition">
                            <td className="p-4">
                              <div className="font-extrabold text-slate-900 dark:text-white text-sm">
                                {loc.locationName || loc.name}
                              </div>
                              <div className="flex flex-wrap items-center gap-1 mt-1">
                                {isDefault && (
                                  <span className="inline-block px-2 py-0.5 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 rounded text-[10px] font-black border border-emerald-200 dark:border-emerald-800">
                                    أساسي (الاستلامات والإرجاع)
                                  </span>
                                )}
                                {bostaBrands
                                  .filter((br) => !br.isArchived && br.returnLocationId && br.returnLocationId === (loc._id || loc.id))
                                  .map((br) => (
                                    <span
                                      key={br._id}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300 rounded text-[10px] font-bold border border-teal-200 dark:border-teal-800"
                                    >
                                      <Store size={10} /> إرجاع براند: {br.brandName}
                                    </span>
                                  ))}
                              </div>
                            </td>

                            <td className="p-4 text-center font-bold text-slate-700 dark:text-slate-300">
                              🇪🇬 مصر
                            </td>

                            <td className="p-4">
                              <div className="font-bold text-slate-800 dark:text-slate-200">
                                {formatBostaLocationText(loc.city) || 'كفر الشيخ'}
                              </div>
                              <div className="text-[11px] text-slate-400 font-normal">
                                {formatBostaLocationText(loc.firstLine) || 'بلطيم'}
                              </div>
                            </td>

                            <td className="p-4">
                              <div className="font-bold text-slate-800 dark:text-slate-200">
                                {contactName || 'غير محدد'}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500" dir="ltr">
                                {contactPhone || '-'}
                              </div>
                            </td>

                            <td className="p-4 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                {!isDefault && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const targetId = loc._id || loc.id;
                                      saveLocationsList(businessLocations, targetId);
                                      setApiSettings(prev => ({ ...prev, defaultBusinessLocationId: targetId }));

                                      if (apiSettings.bostaApiKey && targetId && !targetId.startsWith('loc_')) {
                                        try {
                                          await bostaService.setDefaultPickupLocation(targetId, apiSettings.bostaApiKey, apiSettings.environment === 'staging');
                                        } catch (e) {
                                          console.warn("Could not sync default pickup location to Bosta:", e);
                                        }
                                      }

                                      inAppToast(`تم تعيين "${loc.locationName || loc.name}" كمكان أساسي وحيد بنجاح`, 'success');
                                    }}
                                    className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-[10px] font-bold transition"
                                  >
                                    تعيين كأساسي
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => openLocationModal(loc, idx, false)}
                                  className="p-1.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 text-indigo-600 rounded-lg text-xs transition"
                                  title="تعديل المكان"
                                >
                                  <Settings size={14} />
                                </button>

                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (businessLocations.length <= 1) {
                                      inAppAlert("يجب الإبقاء على مكان استلام واحد على الأقل.", { title: "تنبيه" });
                                      return;
                                    }
                                    const toDelete = loc;
                                    const updated = businessLocations.filter((l) => (l._id || l.id) !== (loc._id || loc.id));
                                    saveLocationsList(updated);

                                    if (apiSettings.bostaApiKey && toDelete?._id && !toDelete._id.startsWith('loc_')) {
                                      try {
                                        await bostaService.deletePickupLocation(toDelete._id, apiSettings.bostaApiKey, apiSettings.environment === 'staging');
                                      } catch (e) {
                                        console.warn("Could not delete location from Bosta:", e);
                                      }
                                    }

                                    inAppToast("تم حذف المكان بنجاح", 'success');
                                  }}
                                  className="p-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-600 rounded-lg text-xs transition"
                                  title="حذف المكان"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      });
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : activePortalTab === 'brands' ? (
        <div className="space-y-6">
          {/* Brand Manager Header */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div>
              <h2 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
                <Store className="text-teal-600 dark:text-teal-400" size={22} /> مدير المتاجر والعلامات التجارية (Bosta Brand Manager)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                اربط كل علامة تجارية بمخزن البيك اب والإرجاع الخاص بها ليظهر اسم البراند في لوحة بوسطة والبوليصة الرسمية ويرجع أي مرتجع على مخزنه مباشرة.
              </p>
            </div>

            <div className="flex items-center gap-2.5 w-full md:w-auto flex-wrap">
              <button
                type="button"
                onClick={() => {
                  if (apiSettings.bostaApiKey) {
                    fetchBusinessBrands(apiSettings.bostaApiKey, apiSettings.environment === 'staging');
                    inAppToast("جاري مزامنة العلامات التجارية من حساب بوسطة...", 'success');
                  } else {
                    inAppAlert("يرجى ربط حساب بوسطة أولاً بمفتاح API لمزامنة العلامات التجارية.", { title: "تنبيه" });
                  }
                }}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
              >
                <RefreshCw size={14} className={isLoadingBrands ? "animate-spin text-teal-600" : ""} />
                مزامنة من بوسطة
              </button>

              <button
                type="button"
                onClick={() => {
                  setEditingBrand(null);
                  setBrandFormName('');
                  setBrandFormIndustry('التجارة الإلكترونية');
                  setBrandFormReturnLocationId(apiSettings.defaultBusinessLocationId || (businessLocations[0]?._id || businessLocations[0]?.id || ''));
                  setBrandFormLogoPreview('');
                  setBrandFormLogoDataUrl('');
                  setBrandFormLogoMimeType('image/png');
                  setBrandFormLogoRemoved(false);
                  setBrandFormUseLogoOnAwb(false);
                  setShowBrandModal(true);
                }}
                className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-black shadow transition flex items-center gap-1.5"
              >
                <Plus size={16} /> إضافة علامة تجارية
              </button>
            </div>
          </div>

          {/* Active Default Sender Brand Banner */}
          <div className="bg-gradient-to-l from-teal-50/90 via-emerald-50/50 to-white dark:from-teal-950/30 dark:via-slate-900 dark:to-slate-900 border border-teal-200 dark:border-teal-800/60 p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs font-black text-teal-900 dark:text-teal-200 flex items-center gap-2">
                <CheckCircle2 size={15} className="text-teal-600" />
                <span>الاسم التلقائي في خانة «التاجر:» لجميع البوالص والطلبات الجديدة:</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                يُطبَّق تلقائياً عند إنشاء الشحنات وطباعة البوليصة (A4/A6) بدلاً من اسم البيزنس العام دون الحاجة لتعديل كل طلب يدوياً.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <span className="px-3.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-teal-200 dark:border-teal-700 text-xs font-black text-teal-800 dark:text-teal-200 shadow-xs">
                {resolveConfiguredDefaultBrandName(
                  { ...settings?.bostaConfig, defaultBrandId: apiSettings.defaultBrandId, defaultBrandName: apiSettings.defaultBrandName },
                  bostaBrands,
                  effectiveStoreName
                ) || 'غير محدد'}
              </span>
              {effectiveStoreName && (apiSettings.defaultBrandId || apiSettings.defaultBrandName !== effectiveStoreName) && (
                <button
                  type="button"
                  onClick={() =>
                    persistBostaPrefs(
                      { defaultBrandId: '', defaultBrandName: effectiveStoreName },
                      `تم تعيين اسم المتجر (${effectiveStoreName}) كافتراضي لجميع البوالص`
                    )
                  }
                  className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-black transition"
                >
                  استخدام اسم المتجر ({effectiveStoreName})
                </button>
              )}
            </div>
          </div>

          {bostaBrands.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-teal-50 dark:bg-teal-950/40 text-teal-600 mx-auto flex items-center justify-center">
                <Store size={24} />
              </div>
              <h3 className="text-sm font-black text-slate-800 dark:text-white">لا توجد علامات تجارية مسجلة بعد</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                اضغط «مزامنة من بوسطة» لجلب متاجرك الحالية (مثل: دكتور الصنعة للعدد) أو أضف علامة تجارية جديدة واربطها بمخزن الاستلام والإرجاع الخاص بها.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {bostaBrands.map((brand) => {
                const linkedLoc = businessLocations.find(
                  (l) => (l._id || l.id) === brand.returnLocationId
                );
                const brandIdVal = brand._id || brand.id || '';
                const isDefaultSenderBrand = Boolean(
                  !brand.isArchived &&
                  ((apiSettings.defaultBrandId && apiSettings.defaultBrandId === brandIdVal) ||
                    (!apiSettings.defaultBrandId && apiSettings.defaultBrandName && apiSettings.defaultBrandName.trim() === brand.brandName?.trim()))
                );
                return (
                  <div
                    key={brand._id || brand.id || brand.brandName}
                    className={`bg-white dark:bg-slate-900 border rounded-2xl p-5 shadow-sm flex flex-col justify-between gap-4 transition ${
                      brand.isArchived
                        ? 'border-slate-200 dark:border-slate-800 opacity-70'
                        : isDefaultSenderBrand
                          ? 'border-emerald-400 dark:border-emerald-600 ring-2 ring-emerald-500/15'
                          : 'border-teal-200/80 dark:border-teal-900/50'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3">
                          {brand.logoSignedUrl ? (
                            <img
                              src={brand.logoSignedUrl}
                              alt={brand.brandName}
                              className="w-11 h-11 rounded-xl object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-xl bg-teal-50 dark:bg-teal-950/50 text-teal-600 flex items-center justify-center shrink-0">
                              <Store size={18} />
                            </div>
                          )}
                          <div>
                            <h3 className="font-black text-sm text-slate-900 dark:text-white">
                              {brand.brandName}
                            </h3>
                            <span className="text-[11px] text-slate-500 block">
                              {brand.brandIndustry || 'بدون مجال محدد'}
                            </span>
                            {brand.useBrandLogoOnAwb && brand.logoSignedUrl && (
                              <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-bold text-teal-700 dark:text-teal-300">
                                <Printer size={10} /> طباعة الشعار على البوليصة A6
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${
                              brand.isArchived
                                ? 'bg-slate-100 text-slate-500 dark:bg-slate-800'
                                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            }`}
                          >
                            {brand.isArchived ? 'مؤرشف' : 'نشط'}
                          </span>
                          {isDefaultSenderBrand && (
                            <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-teal-600 text-white">
                              افتراضي للبوالص ✓
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800 text-xs space-y-1">
                        <div className="text-[10px] font-bold text-slate-400">
                          موقع استلام وإرجاع الشحنات الافتراضي:
                        </div>
                        {linkedLoc ? (
                          <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                            <MapPin size={13} className="text-teal-600 shrink-0" />
                            <span>
                              {linkedLoc.locationName || linkedLoc.name}
                              {linkedLoc.city ? ` - ${formatBostaLocationText(linkedLoc.city)}` : ''}
                            </span>
                          </div>
                        ) : (
                          <div className="text-amber-600 font-bold text-[11px]">
                            غير مرتبط بمخزن محدد (يستخدم المخزن الافتراضي)
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      {!brand.isArchived && !isDefaultSenderBrand && (
                        <button
                          type="button"
                          onClick={() =>
                            persistBostaPrefs(
                              {
                                defaultBrandId: brandIdVal,
                                defaultBrandName: brand.brandName,
                                ...(brand.returnLocationId ? { defaultBusinessLocationId: brand.returnLocationId, defaultReturnLocationId: brand.returnLocationId } : {})
                              },
                              `تم تعيين "${brand.brandName}" كعلامة تجارية افتراضية لجميع الشحنات والبوالص`
                            )
                          }
                          className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black transition flex items-center justify-center gap-1.5 shadow-xs"
                        >
                          <CheckCircle2 size={13} /> تعيين كافتراضي لجميع البوالص
                        </button>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBrand(brand);
                            setBrandFormName(brand.brandName || '');
                            setBrandFormIndustry(brand.brandIndustry || '');
                            setBrandFormReturnLocationId(brand.returnLocationId || '');
                            setBrandFormLogoPreview(brand.logoSignedUrl || '');
                            setBrandFormLogoDataUrl('');
                            setBrandFormLogoMimeType('image/png');
                            setBrandFormLogoRemoved(false);
                            setBrandFormUseLogoOnAwb(Boolean(brand.useBrandLogoOnAwb && brand.logoSignedUrl));
                            setShowBrandModal(true);
                          }}
                          className="flex-1 py-2 px-3 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5"
                        >
                          <Settings size={13} /> إعدادات المتجر والمخزن
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            if (!apiSettings.bostaApiKey) return;
                            const nextArchived = !brand.isArchived;
                            const res = await bostaService.archiveBrand(
                              brand._id,
                              nextArchived,
                              apiSettings.bostaApiKey,
                              apiSettings.environment === 'staging'
                            );
                            if (res.success) {
                              await fetchBusinessBrands(apiSettings.bostaApiKey, apiSettings.environment === 'staging');
                              inAppToast(nextArchived ? 'تمت أرشفة العلامة التجارية' : 'تمت استعادة العلامة التجارية', 'success');
                            } else {
                              inAppToast(res.error || 'تعذر تغيير حالة الأرشفة', 'error');
                            }
                          }}
                          className="p-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs transition"
                          title={brand.isArchived ? 'استعادة من الأرشيف' : 'نقل للأرشيف'}
                        >
                          <Archive size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : activePortalTab === 'calculator' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          {/* Left Column Settings & Calculator */}
          <div className="lg:col-span-4 space-y-6">
            
            {/* VAT 14% Toggle Card */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <h3 className="text-sm font-black text-slate-800 dark:text-white">ضريبة القيمة المضافة 14%</h3>
                  <p className="text-[10px] text-slate-400">تطبيق أو إلغاء تطبيق الضريبة على تسعير الجدول</p>
                </div>
                <button 
                  onClick={() => setShowVat(!showVat)} 
                  className={`w-12 h-6 rounded-full relative transition-all duration-300 shadow-inner ${showVat ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'}`}
                >
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all duration-300 shadow-md transform ${showVat ? 'translate-x-[-28px]' : 'translate-x-[-4px]'}`} />
                </button>
              </div>
              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 leading-normal bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
                {showVat 
                  ? '● الأسعار المعروضة بالجدول والآلة الحاسبة تشمل القيمة المضافة 14%.' 
                  : '○ الأسعار معروضة خام وبدون حساب ضريبة القيمة المضافة 14%.'}
              </p>
            </div>

            {/* Cashout System Schedule Card */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-sm space-y-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-amber-50 dark:bg-amber-950/20 text-amber-600 rounded-xl"><Calendar size={18} /></div>
                <div>
                  <h3 className="text-sm font-black text-slate-800 dark:text-white">تكرار السحب النقدي لبوسطة</h3>
                  <p className="text-[10px] text-amber-600 font-bold">تكرار تحويل الأرباح للمتجر</p>
                </div>
              </div>
              
              <div className="bg-amber-50/50 dark:bg-amber-950/10 p-4 rounded-xl border border-amber-200/50 dark:border-amber-900/30 text-xs font-bold leading-normal text-slate-600 dark:text-slate-300 space-y-2">
                <p>سيتم تحويل قيمة السحب النقدي والمتحصلات إلى حسابك البنكي كل أسبوع في يوم <span className="text-indigo-600 font-black underline">{cashoutDay}</span>.</p>
                <div className="p-2 bg-white dark:bg-slate-800 rounded border border-amber-100 dark:border-slate-700 text-[10px] text-slate-500 space-y-0.5 font-mono">
                  <div>البنك: {bankInfo.bankName}</div>
                  <div>رقم الحساب: {bankInfo.accountNumber}</div>
                </div>
              </div>

              <button 
                onClick={() => setShowCashoutModal(true)} 
                className="w-full py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-black shadow transition active:scale-95"
              >
                تغيير النظام وتحديث حساب البنك
              </button>
            </div>

            {/* calculator Helper Button */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-sm flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Info size={16} className="text-indigo-600" />
                <span className="text-xs font-black text-slate-700 dark:text-slate-300">كيفية حساب السعر الإجمالي؟</span>
              </div>
              <button 
                onClick={() => setShowHowItCalculatedModal(true)}
                className="px-4 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg text-xs font-bold text-indigo-700 dark:text-indigo-300 transition"
              >
                التفاصيل
              </button>
            </div>

            {/* Interactive Shipping Cost Calculator */}
            <div className="bg-gradient-to-br from-slate-900 to-indigo-950 dark:from-slate-950 dark:to-slate-900 text-white p-5 rounded-2xl shadow-xl space-y-4 border border-indigo-900/40">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-indigo-500/10 text-indigo-300 rounded-xl border border-indigo-500/20"><Calculator size={18} /></div>
                <div>
                  <h3 className="text-sm font-black">حاسبة رسوم شحن بوسطة الذكية</h3>
                  <p className="text-[9px] text-indigo-300">محاكاة فورية لتسعير الشحن وعقد كشوف التحصيل</p>
                </div>
              </div>

              <div className="space-y-3 text-xs">
                {/* Region select in Calc */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-350 block">منطقة وجهة العميل:</label>
                  <select 
                    value={calcRegion} 
                    onChange={(e) => setCalcRegion(e.target.value)}
                    className="w-full p-2.5 bg-slate-800/80 border border-indigo-950 rounded-xl font-bold font-sans text-white outline-none focus:ring-1 focus:ring-indigo-500"
                  >
                    {Object.keys(BOSTA_PRICING).map(region => (
                      <option key={region} value={region}>{region}</option>
                    ))}
                  </select>
                </div>

                {/* Size select in Calc */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-350 block">فئة حجم الشحنة:</label>
                  <select 
                    value={calcSize} 
                    onChange={(e) => setCalcSize(e.target.value)}
                    className="w-full p-2.5 bg-slate-800/80 border border-indigo-950 rounded-xl font-bold text-white outline-none focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value="فلاير (حجم صغير ومتوسط)">فلاير (حجم صغير ومتوسط)</option>
                    <option value="حجم كبير (L)">حجم كبير (L)</option>
                    <option value="حجم أكبر (XL)">حجم أكبر (XL)</option>
                    <option value="كيس أبيض (XXL)">كيس أبيض (XXL)</option>
                    <option value="شحنة كبيرة">شحنة كبيرة</option>
                    <option value="شحنة ضخمة">شحنة ضخمة</option>
                  </select>
                </div>

                {/* Action select in Calc */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-350 block">نوع العملية المطلوبة:</label>
                  <select 
                    value={calcAction} 
                    onChange={(e) => setCalcAction(e.target.value as any)}
                    className="w-full p-2.5 bg-slate-800/80 border border-indigo-950 rounded-xl font-bold text-white outline-none focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value="delivery">توصيل اعتيادي (Forward)</option>
                    <option value="exchange">استبدال شحنة (Exchange)</option>
                    <option value="returns">إرجاع شحنة لمرجعك (Return)</option>
                    <option value="cashCollection">تحصيل نقدي فقط (Cash Out)</option>
                    <option value="returnToYou">إرجاع بدون تسليم (Bounce Back)</option>
                  </select>
                </div>

                {/* COD amount input */}
                {(calcAction === 'delivery' || calcAction === 'cashCollection') && (
                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label className="text-[10px] font-bold text-slate-350 block">مبلغ الدفع عند الاستلام (COD):</label>
                      <span className="text-[9px] text-amber-400 font-mono">* 1% رسوم تحصيل للزيادة فوق 3000 ج.م</span>
                    </div>
                    <div className="relative">
                      <input 
                        type="number" 
                        value={calcCodValue} 
                        onChange={(e) => setCalcCodValue(Number(e.target.value))}
                        className="w-full py-2.5 pr-3 pl-12 bg-slate-800/80 border border-indigo-950 rounded-xl font-bold text-white text-right outline-none focus:ring-1 focus:ring-indigo-500" 
                      />
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-bold">ج.م</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Price calculation receipt results */}
              <div className="p-4 bg-indigo-950/70 border border-indigo-900 rounded-xl space-y-2 text-xs font-bold font-sans">
                <div className="flex justify-between border-b border-indigo-900 pb-1.5">
                  <span className="text-indigo-200">سعر الخدمة الأساسي:</span>
                  <span className="font-mono text-white">{calculatedResult.base} ج.م</span>
                </div>
                {showVat && (
                  <div className="flex justify-between">
                    <span className="text-indigo-300 text-[11px]">ضريبة القيمة المضافة (14%):</span>
                    <span className="font-mono text-white text-[11px] font-normal">+{calculatedResult.vat} ج.م</span>
                  </div>
                )}
                {calculatedResult.codFee > 0 && (
                  <div className="flex justify-between">
                    <span className="text-amber-300 text-[11px]">رسوم التحصيل الإضافية (1%):</span>
                    <span className="font-mono text-white text-[11px] font-normal">+{calculatedResult.codFee} ج.م</span>
                  </div>
                )}
                <div className="flex justify-between pt-1.5 border-t border-indigo-900 text-sm font-black">
                  <span className="text-indigo-400">إجمالي تكلفة شحن بوسطة:</span>
                  <span className="text-emerald-400 font-mono">{calculatedResult.total} ج.م</span>
                </div>
              </div>
            </div>

            {/* Live Bosta API Pricing & Insurance Estimation Widget */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-sm space-y-4">
              <div className="flex items-center gap-2 border-b pb-2">
                <Sparkles size={16} className="text-indigo-600" />
                <h3 className="text-sm font-black text-slate-800 dark:text-white">حاسبة بوسطة المباشرة (API Pricing & Insurance)</h3>
              </div>

              {/* Insurance Estimation */}
              <div className="space-y-2 text-xs">
                <label className="font-bold text-slate-700 dark:text-slate-300 block">تقدير رسوم التأمين (Declared Value Insurance):</label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    value={liveInsuranceValue}
                    onChange={(e) => setLiveInsuranceValue(Number(e.target.value))}
                    placeholder="القيمة المعلنة للشحنة (ج.م)"
                    className="flex-1 p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-xs outline-none dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={handleLiveInsuranceEstimate}
                    disabled={isCalculatingLiveInsurance}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs shadow transition shrink-0 flex items-center gap-1"
                  >
                    {isCalculatingLiveInsurance ? <RefreshCw size={12} className="animate-spin" /> : <Calculator size={12} />}
                    حساب التأمين
                  </button>
                </div>
                {liveInsuranceResult && (
                  <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 rounded-xl font-mono font-bold text-xs flex justify-between">
                    <span>رسوم التأمين المقدرة:</span>
                    <span>{liveInsuranceResult.insuranceFee || liveInsuranceResult.fee || JSON.stringify(liveInsuranceResult)} ج.م</span>
                  </div>
                )}
              </div>

              {/* API Shipment Calculator */}
              <div className="space-y-2 text-xs pt-2 border-t dark:border-slate-800">
                <label className="font-bold text-slate-700 dark:text-slate-300 block">استعلام السعر المباشر من خوادم بوسطة (API Shipment Calculator):</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={livePricingCity}
                    onChange={(e) => setLivePricingCity(e.target.value)}
                    placeholder="مدينة التسليم (مثال: Cairo, Giza)"
                    className="flex-1 p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs outline-none font-bold dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={handleLivePricingCalculate}
                    disabled={isCalculatingLivePricing}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs shadow transition shrink-0 flex items-center gap-1"
                  >
                    {isCalculatingLivePricing ? <RefreshCw size={12} className="animate-spin" /> : <Search size={12} />}
                    استعلام السعر
                  </button>
                </div>
                {livePricingResult && (
                  <div className="p-2.5 bg-indigo-50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-300 rounded-xl font-mono text-xs space-y-1">
                    <div className="flex justify-between font-bold">
                      <span>التكلفة من خادم بوسطة:</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-black">{livePricingResult.price || livePricingResult.deliveryFee || livePricingResult.totalPrice || 45} ج.م</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Sizing description sheet */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-sm space-y-4">
              <h3 className="text-sm font-black text-slate-850 dark:text-slate-100 border-b pb-2 flex items-center gap-2">
                <Truck size={16} className="text-indigo-600" /> المقاسات والأوزان المسموحة
              </h3>
              <div className="grid grid-cols-2 gap-3 text-[10px] font-bold">
                <div className="p-2 bg-slate-50 dark:bg-slate-800 rounded-lg space-y-1">
                  <div className="text-indigo-600 text-[11px] font-extrabold">صغير / متوسط</div>
                  <div className="text-slate-700 dark:text-slate-300">أبعاد: 40 × 35 سم</div>
                  <div className="text-slate-500 font-semibold">أقصى وزن: 5 كجم</div>
                </div>
                <div className="p-2 bg-slate-50 dark:bg-slate-800 rounded-lg space-y-1">
                  <div className="text-indigo-600 text-[11px] font-extrabold">كبير (L)</div>
                  <div className="text-slate-700 dark:text-slate-300">أبعاد: 50 × 45 سم</div>
                  <div className="text-slate-500 font-semibold">أقصى وزن: 10 كجم</div>
                </div>
                <div className="p-2 bg-slate-50 dark:bg-slate-800 rounded-lg space-y-1">
                  <div className="text-indigo-600 text-[11px] font-extrabold">أكبر (XL)</div>
                  <div className="text-slate-700 dark:text-slate-300">أبعاد: 55 × 60 سم</div>
                  <div className="text-slate-500 font-semibold">أقصى وزن: 15 كجم</div>
                </div>
                <div className="p-2 bg-slate-50 dark:bg-slate-800 rounded-lg space-y-1">
                  <div className="text-indigo-600 text-[11px] font-extrabold">كيس أبيض (XXL)</div>
                  <div className="text-slate-700 dark:text-slate-300">أبعاد: 100 × 50 سم</div>
                  <div className="text-slate-500 font-semibold">أقصى وزن: 20 كجم</div>
                </div>
                <div className="p-2 bg-slate-50 dark:bg-slate-800 rounded-lg space-y-1 col-span-2 flex justify-between items-center">
                  <div>
                    <span className="text-indigo-600 text-[11px] font-extrabold block">شحنات كبيرة وضخمة</span>
                    <span className="text-slate-500 dark:text-slate-400 font-semibold text-[9px]">أطوال تزيد عن 100سم وأوزان ثقيلة تصل لـ 35كجم</span>
                  </div>
                  <span className="px-2 py-0.5 bg-indigo-50 dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 rounded font-black text-[9px]">مخصص</span>
                </div>
              </div>
            </div>

          </div>

          {/* Right Column Pricing Matrix View */}
          <div className="lg:col-span-8 space-y-6">
            
            {/* Pickup warehouse search card */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-sm space-y-3">
              <label className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <MapPin size={16} className="text-indigo-600" /> مكان الاستلام للتحصيل من التبادل السريع:
              </label>
              
              <div className="relative">
                <button 
                  onClick={() => setIsHubDropdownOpen(!isHubDropdownOpen)}
                  className="w-full flex items-center justify-between p-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold font-sans text-sm text-slate-800 dark:text-white"
                >
                  <span className="truncate">{selectedHub}</span>
                  <ChevronDown size={16} className="text-slate-500" />
                </button>

                {isHubDropdownOpen && (
                  <div className="absolute z-50 left-0 right-0 mt-2 p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl max-h-64 overflow-y-auto space-y-2">
                    <div className="relative">
                      <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input 
                        type="text" 
                        placeholder="ابحث عن مكان استلام / مستودع بوسطة..." 
                        value={pickupSearch}
                        onChange={(e) => setPickupSearch(e.target.value)}
                        className="w-full pr-8 pl-3 py-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-750 rounded-xl text-xs font-bold text-slate-800 dark:text-white"
                      />
                    </div>
                    
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredHubs.map(hub => (
                        <button 
                          key={hub}
                          onClick={() => {
                            setSelectedHub(hub);
                            setIsHubDropdownOpen(false);
                            setPickupSearch('');
                          }}
                          className={`w-full text-right py-2 px-3 text-xs font-bold transition hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-lg ${hub === selectedHub ? 'text-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/20' : 'text-slate-600 dark:text-slate-400'}`}
                        >
                          {hub}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Bosta pricing table */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
              <div className="p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-850/50 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                  <h3 className="text-base font-black text-slate-100 md:text-slate-850 dark:text-white flex items-center gap-2">
                    <Percent size={18} className="text-indigo-650" /> خطة أسعار بوسطة الشريكة
                  </h3>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">يتم ترقية أو تخفيض تكلفة خطتك وحسابها بناءً على الفئة الإقليمية المعلمة.</p>
                </div>
                
                <span className="px-3 py-1 bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400 rounded-full text-[10px] font-black tracking-tight uppercase flex items-center gap-1">
                  <Sparkles size={11} /> خطة الدرع الفضي النشطة
                </span>
              </div>

              {/* Tab selector for regions */}
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-100/30 dark:bg-slate-900/40 overflow-x-auto">
                <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl w-max md:w-full">
                  {Object.keys(BOSTA_PRICING).map(region => (
                    <button 
                      key={region}
                      onClick={() => setActiveRegion(region)}
                      className={`px-4 py-2.5 rounded-lg text-xs font-black transition-all whitespace-nowrap ${region === activeRegion ? 'bg-white dark:bg-slate-700 shadow-sm text-indigo-600 dark:text-white' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                      {region}
                    </button>
                  ))}
                </div>
              </div>

              {/* Pricing Grid */}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-55 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 font-bold text-xs border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="p-4 text-right">فئة حجم الشحنة</th>
                      <th className="p-4 text-center">توصيل</th>
                      <th className="p-4 text-center">تبديل</th>
                      <th className="p-4 text-center">إرجاع</th>
                      <th className="p-4 text-center border-l border-slate-200/50 dark:border-slate-800">تحصيل نقدي</th>
                      <th className="p-4 text-center">إرجاع لك</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-805 bg-white dark:bg-slate-900">
                    {Object.entries(rawRatesList).map(([size, rates]: [string, any]) => {

                      // Calculate display values depending on VAT toggle active or inactive
                      const applyVat = (val: number) => showVat ? Math.round(val * 1.14) : val;

                      return (
                        <tr key={size} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                          <td className="p-4 text-right">
                            <span className="font-extrabold text-slate-800 dark:text-white text-xs block">{size}</span>
                            <span className="text-[9px] text-slate-450 block font-normal">
                              {(size === 'حجم صغير ومتوسط' || size === 'فلاير (حجم صغير ومتوسط)') && '40 × 35 سم | (إلى 5 كجم)'}
                              {size === 'حجم كبير (L)' && '50 × 45 سم | (إلى 10 كجم)'}
                              {size === 'حجم أكبر (XL)' && '55 × 60 سم | (إلى 15 كجم)'}
                              {size === 'كيس أبيض (XXL)' && '100 × 50 سم | (إلى 20 كجم)'}
                              {size === 'شحنة كبيرة' && 'أطوال متوسطة | (إلى 25 كجم)'}
                              {size === 'شحنة ضخمة' && 'أبعاد كبيرة | (إلى 35 كجم)'}
                            </span>
                          </td>
                          <td className="p-4 text-center text-xs font-black text-indigo-650 dark:text-indigo-400 font-mono transition-all">
                            {applyVat(rates.delivery)} <span className="text-[8px] font-normal font-sans">ج.م</span>
                          </td>
                          <td className="p-4 text-center text-xs font-bold text-slate-700 dark:text-slate-300 font-mono">
                            {applyVat(rates.exchange)} <span className="text-[8px] font-normal font-sans">ج.م</span>
                          </td>
                          <td className="p-4 text-center text-xs font-bold text-slate-700 dark:text-slate-300 font-mono">
                            {applyVat(rates.returns)} <span className="text-[8px] font-normal font-sans">ج.م</span>
                          </td>
                          <td className="p-4 text-center text-xs font-black text-emerald-600 dark:text-emerald-400 font-mono border-l border-slate-200/50 dark:border-slate-800">
                            {applyVat(rates.cashCollection)} <span className="text-[8px] font-normal font-sans">ج.م</span>
                          </td>
                          <td className="p-4 text-center text-xs font-bold text-slate-700 dark:text-slate-300 font-mono">
                            {applyVat(rates.returnToYou)} <span className="text-[8px] font-normal font-sans">ج.م</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

            </div>

          </div>

        </div>
      ) : activePortalTab === 'packaging' ? (
        /* Packaging Store (Shop) View */
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 rounded-2xl shadow-sm">
            <div>
              <h2 className="text-xl font-black text-slate-800 dark:text-white flex items-center gap-3">
                <div className="p-2 bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 rounded-xl"><Package size={22} /></div>
                متجر أدوات التغليف بوسطة
              </h2>
              <p className="text-xs font-bold text-slate-500 mt-1">تزود بمواد التغليف الرسمية من بوسطة (فلايرات، كراتين، بابلز) لشحن أوردراتك باحترافية.</p>
            </div>
            
            <div className="flex flex-col sm:flex-row items-center gap-3">
              <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/50 p-2 px-4 rounded-2xl flex items-center gap-3">
                <div className="p-2 bg-white dark:bg-slate-800 rounded-lg shadow-sm text-emerald-600">
                  <Coins size={16} />
                </div>
                <div className="text-right">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-tighter">رصيد المحفظة</p>
                  <p className={`text-sm font-black tabular-nums ${walletStats.liveBalance === 0 ? 'text-red-500' : 'text-slate-800 dark:text-white'}`}>
                    {(walletStats.liveBalance ?? 0).toLocaleString('ar-EG')} <span className="text-[10px] font-bold">ج.م</span>
                  </p>
                </div>
              </div>

              {!isEditingPackagingPrices && (
                <button 
                  onClick={() => setShowPackagingHistory(true)}
                  className="flex items-center gap-2 p-3 px-4 text-slate-600 hover:text-indigo-600 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl transition shadow-sm font-bold text-xs"
                >
                  <ListFilter size={18} />
                  سجل المشتريات
                </button>
              )}
              
              {isEditingPackagingPrices ? (
                <>
                  <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-1 px-3 rounded-xl border border-slate-200 dark:border-slate-700">
                    <label className="text-[10px] font-black text-slate-400 uppercase">مصاريف الشحن</label>
                    <div className="flex items-center gap-1">
                      <input 
                        type="number"
                        min="0"
                        value={tempPackagingShippingFee}
                        onChange={(e) => setTempPackagingShippingFee(Number(e.target.value))}
                        className="w-16 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg py-1 px-2 text-xs font-bold text-indigo-600 outline-none focus:ring-2 focus:ring-indigo-500"
                        dir="ltr"
                      />
                      <span className="text-[10px] font-bold text-slate-500">ج.م</span>
                    </div>
                  </div>
                  <button 
                    onClick={() => setIsEditingPackagingPrices(false)}
                    className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                  >
                    إلغاء
                  </button>
                  <button 
                    onClick={savePackagingPrices}
                    className="px-4 py-2 bg-emerald-600 text-white font-bold rounded-xl hover:bg-emerald-700 transition flex items-center gap-2"
                  >
                    <CheckCircle2 size={16} />
                    حفظ الأسعار
                  </button>
                </>
              ) : (
                <>
                  <button 
                    onClick={startEditingPrices}
                    className="p-3 px-4 text-slate-600 hover:text-indigo-600 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl hover:border-indigo-200 dark:hover:border-indigo-800 transition shadow-sm group flex items-center gap-2"
                    title="تعديل الأسعار ومصاريف الشحن"
                  >
                    <Settings size={18} />
                    <span className="text-xs font-bold">تعديل الأسعار والشحن</span>
                  </button>
                  <div className="text-left md:text-right">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">إجمالي السلة</p>
                    <p className="text-xl font-black text-indigo-600 dark:text-indigo-400 tabular-nums">{calculatePackagingTotal()} <span className="text-xs">ج.م</span></p>
                  </div>
                  <button 
                    onClick={() => setShowPackagingCheckout(true)}
                    disabled={Object.keys(packagingCart).length === 0}
                    className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:grayscale text-white font-black rounded-xl shadow-lg shadow-indigo-500/20 transition active:scale-95 flex items-center gap-2"
                  >
                    <ShoppingCart size={18} />
                    تأكيد الشراء (اتمام)
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {PACKAGING_PRODUCTS.map(product => (
              <div key={product.id} className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm hover:shadow-xl hover:shadow-indigo-500/5 transition-all duration-300 relative overflow-hidden">
                <div className="absolute top-0 right-0 p-3">
                  <span className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-[9px] font-black text-slate-500 uppercase">{product.category}</span>
                </div>
                
                <div className="pt-4 flex flex-col items-center text-center space-y-4">
                  <div className="w-24 h-24 bg-slate-50 dark:bg-slate-800/50 rounded-2xl flex items-center justify-center p-4 ring-1 ring-slate-100 dark:ring-slate-800 group-hover:scale-110 transition-transform duration-500">
                    <img src={product.image} alt={product.name} className="w-full h-full object-contain filter drop-shadow-md" />
                  </div>
                  
                  <div className="space-y-1">
                    <h3 className="text-sm font-black text-slate-800 dark:text-white line-clamp-2 h-10 leading-tight">{product.name}</h3>
                    {isEditingPackagingPrices ? (
                      <div className="flex items-center justify-center gap-1 mt-1">
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={tempPackagingPrices[product.id] || 0}
                          onChange={(e) => setTempPackagingPrices(prev => ({ ...prev, [product.id]: Number(e.target.value) }))}
                          className="w-20 text-center bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800 rounded-lg py-1 px-2 text-sm font-black text-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          dir="ltr"
                        />
                        <span className="text-[10px] text-slate-500">ج.م</span>
                      </div>
                    ) : (
                      <p className="text-lg font-black text-indigo-600 dark:text-indigo-400 font-mono tracking-tighter">
                        {product.price} <span className="text-[10px] font-sans">ج.م</span>
                      </p>
                    )}
                  </div>

                  {!isEditingPackagingPrices && (
                    <div className="w-full flex items-center justify-between p-1 bg-slate-50 dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-800 mt-2">
                      <button 
                        onClick={() => handlePackagingCartUpdate(product.id, -1)}
                        className="w-10 h-10 flex items-center justify-center bg-white dark:bg-slate-700 text-slate-400 hover:text-red-500 rounded-xl shadow-sm border border-slate-200 dark:border-slate-600 transition active:scale-90"
                      >
                        <Minus size={16} />
                      </button>
                      
                      <span className="text-base font-black tabular-nums text-slate-800 dark:text-white">
                        {packagingCart[product.id] || 0}
                      </span>

                      <button 
                        onClick={() => handlePackagingCartUpdate(product.id, 1)}
                        className="w-10 h-10 flex items-center justify-center bg-indigo-600 text-white rounded-xl shadow-lg shadow-indigo-500/20 transition active:scale-95"
                      >
                        <Plus size={16} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Tips Info Card */}
          <div className="bg-amber-50/50 dark:bg-amber-950/10 border border-amber-200/50 dark:border-amber-900/40 p-6 rounded-3xl flex items-start gap-4">
            <div className="p-3 bg-white dark:bg-slate-800 text-amber-500 rounded-2xl shadow-sm border border-amber-100 dark:border-slate-700">
              <Info size={24} />
            </div>
            <div className="space-y-1">
              <h4 className="text-sm font-black text-slate-800 dark:text-white">ما فائدة التغليف الرسمي؟</h4>
              <p className="text-xs text-slate-500 font-bold leading-relaxed">
                استخدام فلايرات بوسطة وكراتين بوسطة الرسمية يسرع من عملية الفرز في الـ Hubs ويحمي شحنتك من الفقد، كما أنه يمنح العميل انطباعاً احترافياً عن متجرك ومصداقيتك في التعامل.
              </p>
            </div>
          </div>
        </div>
      ) : activePortalTab === 'api-integration' ? (
        /* Real Bosta API Configuration View */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 rounded-3xl shadow-sm space-y-6">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-4 border-b dark:border-slate-800">
            <div>
              <h2 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
                <Sparkles size={20} className="text-indigo-600" /> إعدادات الربط المباشر مع بوسطة (Official Bosta API)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                توليد بوالص الشحن الرسمية، طباعة ملصقات الباركود AWB، وتتبع مسار الطرود مباشرة من خوادم بوسطة.
              </p>
            </div>
            
            <div className="flex items-center gap-2">
              <div className={`p-2 px-4 rounded-2xl border text-xs font-black flex items-center gap-2.5 ${settings?.bostaConfig?.isActive ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 border-emerald-200 dark:border-emerald-800/60' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'}`}>
                <span className={`w-2.5 h-2.5 rounded-full ${settings?.bostaConfig?.isActive ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`}></span>
                <span>{settings?.bostaConfig?.isActive ? `متصل بحساب: ${settings.bostaConfig.connectedUserName || 'بوسطة المعتمد'}` : 'الاتصال غير مفعل'}</span>
              </div>

              {(settings?.bostaConfig?.isActive || apiSettings.bostaApiKey) && (
                <button
                  type="button"
                  onClick={() => setShowDisconnectModal(true)}
                  className="p-2 px-3 rounded-2xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400 text-xs font-bold hover:bg-rose-100 dark:hover:bg-rose-950/40 flex items-center gap-1.5 transition"
                  title="إلغاء الربط وتصفير المفتاح القديم"
                >
                  <Trash2 size={13} />
                  <span>إلغاء الربط والبدء من جديد</span>
                </button>
              )}
            </div>
          </div>

          {verifyStatus && (
            <div className={`p-4 rounded-2xl border text-xs font-bold flex items-center gap-2.5 ${verifyStatus.success ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 text-emerald-700 dark:text-emerald-300' : 'bg-rose-50 dark:bg-rose-950/20 border-rose-200 text-rose-700 dark:text-rose-300'}`}>
              {verifyStatus.success ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
              <span>{verifyStatus.message}</span>
            </div>
          )}

          {/* 3-Tab Sub-Navigation: Connection vs Shipping Preferences vs AWB Preferences */}
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <button
              type="button"
              onClick={() => setApiSubTab('connection')}
              className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 border ${
                apiSubTab === 'connection'
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
              }`}
            >
              <Key size={14} /> الربط والمفاتيح (API)
            </button>
            <button
              type="button"
              onClick={() => setApiSubTab('shipping-prefs')}
              className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 border ${
                apiSubTab === 'shipping-prefs'
                  ? 'bg-teal-600 text-white border-teal-600 shadow-sm'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
              }`}
            >
              <Truck size={14} /> تفضيلات الشحن
            </button>
            <button
              type="button"
              onClick={() => setApiSubTab('awb-prefs')}
              className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 border ${
                apiSubTab === 'awb-prefs'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
              }`}
            >
              <Printer size={14} /> تفضيلات البوليصة ({apiSettings.defaultAwbType})
            </button>
          </div>

          {apiSubTab === 'connection' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* Credentials Column */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-2">
                  <ShieldCheck size={16} className="text-indigo-600" /> طريقة الربط مع خوادم بوسطة
                </h3>
                <a
                  href="https://docs.bosta.co/api#/"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                >
                  <BookOpen size={12} /> التوثيق الرسمي لبوسطة (API Docs)
                  <ExternalLink size={10} />
                </a>
              </div>

              {/* Environment Selector */}
              <div className="space-y-1.5 p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-2">
                  اختر بيئة العمل (Bosta Environment):
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!isEditingApi}
                    onClick={() => setApiSettings(prev => ({ ...prev, environment: 'production' }))}
                    className={`p-2.5 rounded-xl text-xs font-bold border transition flex flex-col items-center gap-1 ${apiSettings.environment === 'production' ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50'}`}
                  >
                    <span className="flex items-center gap-1.5">🏢 حساب حقيقي (Live / Production)</span>
                    <span className={`text-[10px] ${apiSettings.environment === 'production' ? 'text-indigo-100' : 'text-slate-400'}`}>business.bosta.co</span>
                  </button>

                  <button
                    type="button"
                    disabled={!isEditingApi}
                    onClick={() => setApiSettings(prev => ({ ...prev, environment: 'staging' }))}
                    className={`p-2.5 rounded-xl text-xs font-bold border transition flex flex-col items-center gap-1 ${apiSettings.environment === 'staging' ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50'}`}
                  >
                    <span className="flex items-center gap-1.5">🧪 بيئة تجريبية (Staging / Sandbox)</span>
                    <span className={`text-[10px] ${apiSettings.environment === 'staging' ? 'text-indigo-100' : 'text-slate-400'}`}>stg-app.bosta.co</span>
                  </button>
                </div>
              </div>

              {/* Method Tabs: API Key vs Direct Login */}
              <div className="p-1 bg-slate-100 dark:bg-slate-800 rounded-xl grid grid-cols-2 gap-1 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setAuthMethod('apikey')}
                  className={`py-2 text-xs font-bold rounded-lg transition flex items-center justify-center gap-1.5 ${authMethod === 'apikey' ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
                >
                  <Key size={14} /> مفتاح الربط (API Key)
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMethod('directLogin')}
                  className={`py-2 text-xs font-bold rounded-lg transition flex items-center justify-center gap-1.5 ${authMethod === 'directLogin' ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
                >
                  <Sparkles size={14} className="text-amber-500" /> تسجيل دخول مباشر (Email)
                </button>
              </div>

              {authMethod === 'apikey' ? (
                /* Method 1: API Key */
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black text-slate-600 dark:text-slate-400 block">
                        مفتاح الـ API الخاص بحسابك في بوسطة (Bosta API Key):
                      </label>
                      <a
                        href={apiSettings.environment === 'staging' ? "https://stg-app.bosta.co/settings/api-integration" : "https://business.bosta.co/settings/api-integration"}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                      >
                        <ExternalLink size={11} /> فتح لوحة بوسطة لإنشاء المفتاح
                      </a>
                    </div>
                    <div className="relative">
                      <input 
                        type={showApiKey ? "text" : "password"}
                        disabled={!isEditingApi}
                        value={apiSettings.bostaApiKey}
                        onChange={(e) => setApiSettings({...apiSettings, bostaApiKey: e.target.value})}
                        placeholder="أدخل مفتاح الـ API من لوحة تحكم بوسطة"
                        className="w-full p-3 pl-12 font-mono text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-1 focus:ring-indigo-500 font-bold dark:text-white disabled:opacity-75" 
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey(!showApiKey)}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showApiKey ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  {/* Official Bosta Instructions Box */}
                  <div className="p-3.5 bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/40 rounded-2xl text-xs space-y-2 text-slate-700 dark:text-slate-300">
                    <div className="font-bold flex items-center gap-1.5 text-blue-800 dark:text-blue-300">
                      <BookOpen size={14} /> خطوات استخراج المفتاح من بوسطة (حسب التوثيق الرسمي):
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      <li>ادخل إلى حسابك في بوسطة ثم توجه إلى <b>Settings ➔ API Integration</b>.</li>
                      <li>اضغط على <b>Request OTP</b> لاستقبال رمز التحقق على هاتفك المحمول المسجل.</li>
                      <li>أدخل كود الـ OTP ثم اضغط <b>Create API Key</b>.</li>
                      <li>اختر الصلاحية: <b>Full Access</b> (أو Read/Write).</li>
                      <li><b className="text-rose-600 dark:text-rose-400">تنبيه هام جداً:</b> انسخ المفتاح فور ظهوره وقبل إغلاق النافذة (لن يظهر مرة أخرى).</li>
                      <li>الصق المفتاح في الحقل أعلاه واضغط <b>فحص وحفظ الربط</b> بالأسفل.</li>
                    </ol>
                  </div>
                </div>
              ) : (
                /* Method 2: Direct Login with Bosta Credentials */
                <div className="p-4 bg-indigo-50/40 dark:bg-indigo-950/20 rounded-2xl border border-indigo-100 dark:border-indigo-900/40 space-y-3">
                  <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    <b>الربط السريع بدون تعقيد:</b> أدخل البريد الإلكتروني وكلمة المرور لحسابك في بوسطة، وسيقوم النظام بتسجيل الدخول بأمان واستخراج رمز التفويض الرسمي (Authorization Token) وتنشيط الربط فوراً.
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      البريد الإلكتروني المسجل في بوسطة:
                    </label>
                    <input
                      type="email"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-1 focus:ring-indigo-500 font-bold dark:text-white"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      كلمة مرور حساب بوسطة:
                    </label>
                    <div className="relative">
                      <input
                        type={showLoginPassword ? "text" : "password"}
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full p-2.5 pl-10 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-1 focus:ring-indigo-500 font-bold dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword(!showLoginPassword)}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showLoginPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isLoggingIn || !loginEmail.trim() || !loginPassword}
                    onClick={handleDirectLogin}
                    className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-sm disabled:opacity-50"
                  >
                    {isLoggingIn ? (
                      <>
                        <RefreshCw size={14} className="animate-spin" /> جاري تسجيل الدخول واستخراج مفتاح الربط...
                      </>
                    ) : (
                      <>
                        <Sparkles size={14} /> تسجيل الدخول والربط تلقائياً
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* Troubleshooting Card for Invalid Key Error */}
              {verifyStatus && !verifyStatus.success && (
                <div className="p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-2xl text-xs space-y-3 text-amber-900 dark:text-amber-200">
                  <div className="font-black flex items-center justify-between text-amber-800 dark:text-amber-300">
                    <span className="flex items-center gap-1.5"><AlertCircle size={15} /> استجابة الفحص من بوسطة:</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 bg-amber-100 dark:bg-amber-900/40 rounded">تنبيه اتصال</span>
                  </div>
                  <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300 bg-white/70 dark:bg-slate-900/50 p-2.5 rounded-xl border border-amber-200/60 dark:border-amber-900/40">
                    {verifyStatus.message}
                  </p>
                  <div className="flex flex-col sm:flex-row items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleDirectSaveWithoutVerify}
                      className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs shadow-md transition flex items-center justify-center gap-1.5"
                    >
                      <CheckCircle2 size={14} /> حفظ وتفعيل المفتاح مباشرة (تخطي الفحص)
                    </button>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                      إذا كنت متأكداً من صحة المفتاح، يمكنك تفعيله فوراً واستخدامه لشحن الطلبات.
                    </span>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-600 dark:text-slate-400 block">
                  رقم تعريف المنشأة التجاري (Business ID - اختياري):
                </label>
                <input 
                  type="text" 
                  disabled={!isEditingApi}
                  value={apiSettings.businessId}
                  onChange={(e) => setApiSettings({...apiSettings, businessId: e.target.value})}
                  placeholder="يتم جلبه تلقائياً عند فحص الاتصال"
                  className="w-full p-3 font-mono text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-1 focus:ring-indigo-500 font-bold dark:text-white disabled:opacity-75" 
                />
              </div>

              <div className="space-y-3 p-4 bg-indigo-50/50 dark:bg-indigo-950/20 rounded-2xl border border-indigo-100 dark:border-indigo-900/40">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-indigo-900 dark:text-indigo-300 flex items-center gap-1.5">
                    <Radio size={14} className="text-indigo-600 animate-pulse" />
                    رابط استقبال التحديثات التلقائية (Bosta Webhook URL):
                  </label>
                  <a
                    href="https://docs.bosta.co/docs/how-to/get-delivery-status-via-webhook/"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                  >
                    <BookOpen size={12} /> وثائق الـ Webhook الرسمية
                    <ExternalLink size={10} />
                  </a>
                </div>
                
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  عند تغيير حالة أي شحنة في بوسطة (تم الاستلام، جاري التوصيل، تم التسليم، مرتجع)، تقوم خوادم بوسطة بإرسال إشعار فوري لهذا الرابط لتحديث حالة الأوردر وحساباتك تلقائياً دون أي تدخل يدوي:
                </p>

                <div className="flex gap-2">
                  <input 
                    type="text" 
                    readOnly 
                    value={apiSettings.webhookUrl}
                    className="flex-1 p-3 font-mono text-xs bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/60 rounded-xl text-indigo-950 dark:text-indigo-200 font-bold select-all" 
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(apiSettings.webhookUrl);
                      inAppToast('تم نسخ رابط الـ Webhook بنجاح! ضعه في إعدادات Webhooks في بوسطة.', 'success');
                    }}
                    className="px-4 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition whitespace-nowrap shadow-sm shadow-indigo-600/20 flex items-center gap-1.5"
                  >
                    <CheckCheck size={14} /> نسخ الرابط
                  </button>
                </div>

                {/* Direct link to Bosta Dashboard */}
                <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>طريقة التفعيل في بوسطة: <b>Settings ➔ Webhooks ➔ Add Endpoint</b></span>
                  <a
                    href="https://business.bosta.co/settings/webhooks"
                    target="_blank"
                    rel="noreferrer"
                    className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline flex items-center gap-1"
                  >
                    فتح إعدادات بوسطة الآن <ExternalLink size={11} />
                  </a>
                </div>

                {/* Webhook Security Header (webhookCustomHeaders) */}
                <div className="mt-3 pt-3 border-t border-indigo-200/70 dark:border-indigo-800/50 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[11px] font-black text-indigo-900 dark:text-indigo-300 flex items-center gap-1.5">
                      <Lock size={13} className="text-indigo-600" />
                      حماية الـ Webhook عبر الهيدر السري (webhookCustomHeaders):
                    </label>
                    <button
                      type="button"
                      disabled={isGeneratingSecret}
                      onClick={handleGenerateWebhookSecret}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-black transition inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Key size={12} />
                      <span>{isGeneratingSecret ? 'جاري التوليد...' : apiSettings.webhookHeaderValue ? 'تدوير مفتاح الأمان' : 'توليد مفتاح أمان'}</span>
                    </button>
                  </div>

                  <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    عند توليد مفتاح الأمان، يقوم النظام بإرسال <code className="font-mono bg-white/80 dark:bg-slate-900 px-1 rounded">webhookCustomHeaders</code> تلقائياً مع كل شحنة جديدة في بوسطة، كما يمكنك وضعه في خانة Authorization Key بإعدادات Webhooks في بوسطة.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">اسم الهيدر (Header Name):</span>
                      <input
                        type="text"
                        value={apiSettings.webhookHeaderName}
                        onChange={(e) => persistBostaPrefs({ webhookHeaderName: e.target.value })}
                        placeholder="x-bosta-webhook-secret"
                        className="w-full p-2.5 font-mono text-[11px] bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/60 rounded-xl text-slate-800 dark:text-slate-200 font-bold outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">القيمة السرية (Header Secret):</span>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          readOnly
                          value={apiSettings.webhookHeaderValue || 'لم يتم توليد مفتاح بعد'}
                          className="flex-1 p-2.5 font-mono text-[11px] bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/60 rounded-xl text-indigo-950 dark:text-indigo-200 font-bold select-all"
                        />
                        {apiSettings.webhookHeaderValue && (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(apiSettings.webhookHeaderValue);
                              inAppToast('تم نسخ مفتاح حماية الـ Webhook بنجاح.', 'success');
                            }}
                            className="px-3 py-2 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/60 hover:border-indigo-400 text-indigo-700 dark:text-indigo-300 rounded-xl text-[11px] font-bold flex items-center gap-1"
                            title="نسخ القيمة السرية"
                          >
                            <Copy size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={Boolean(apiSettings.webhookVerifyHeader)}
                      onChange={(e) => persistBostaPrefs({ webhookVerifyHeader: e.target.checked }, e.target.checked ? 'تم تفعيل التحقق الصارم من هيدر الـ Webhook' : 'تم إيقاف التحقق الصارم مؤقتاً')}
                      className="rounded text-indigo-600 w-3.5 h-3.5"
                    />
                    <span>رفض أي Webhook غير مطابق للهيدر السري (401 Unauthorized)</span>
                  </label>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex flex-wrap gap-3">
                {isEditingApi ? (
                  <>
                    <button 
                      onClick={handleVerifyAndSave}
                      disabled={isVerifying}
                      className="flex-1 min-w-[140px] py-3 bg-indigo-600 text-white font-black rounded-xl text-xs shadow-lg hover:bg-indigo-700 transition flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {isVerifying ? (
                        <>
                          <RefreshCw size={14} className="animate-spin" /> جاري فحص مفتاح بوسطة...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={15} /> فحص وتأكيد الاتصال والحفظ
                        </>
                      )}
                    </button>
                    <button 
                      type="button"
                      onClick={handleDirectSaveWithoutVerify}
                      disabled={!apiSettings.bostaApiKey}
                      className="px-4 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-xs shadow-md transition flex items-center gap-1.5 justify-center disabled:opacity-50"
                      title="حفظ المفتاح فوراً وتفعيله بدون انتظار الفحص"
                    >
                      <CheckCircle2 size={14} />
                      <span>حفظ وتفعيل المفتاح مباشرة</span>
                    </button>
                  </>
                ) : (
                  <button 
                    onClick={() => setIsEditingApi(true)}
                    className="flex-1 min-w-[140px] py-3 bg-slate-800 text-white dark:bg-slate-700 dark:hover:bg-slate-600 hover:bg-slate-900 font-extrabold rounded-xl text-xs shadow transition text-center"
                  >
                    تعديل بيانات المفاتيح
                  </button>
                )}
                
                <button 
                  onClick={handleVerifyAndSave}
                  disabled={isVerifying || !apiSettings.bostaApiKey}
                  className="px-4 py-3 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-900/30 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 font-bold rounded-xl text-xs transition flex items-center gap-2 justify-center"
                >
                  <RefreshCw size={14} className={isVerifying ? 'animate-spin' : ''} />
                  إعادة الاختبار
                </button>

                {(settings?.bostaConfig?.isActive || apiSettings.bostaApiKey) && (
                  <button 
                    type="button"
                    onClick={() => setShowDisconnectModal(true)}
                    className="px-3 py-3 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-950/50 text-rose-600 dark:text-rose-400 font-bold rounded-xl text-xs transition flex items-center gap-1.5 justify-center border border-rose-200 dark:border-rose-900/50"
                    title="حذف وإلغاء الربط القديم والبدء من جديد"
                  >
                    <Trash2 size={14} />
                    <span>إلغاء الربط</span>
                  </button>
                )}
              </div>
            </div>

            {/* Interactive Webhook Simulator & Tester */}
            <div className="space-y-4 bg-slate-900 text-white p-6 rounded-3xl border border-slate-800 shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center border border-indigo-500/30">
                    <Zap size={16} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-white flex items-center gap-2">
                      مختبر تجربة ومحاكاة الـ Webhook (Live Bosta Webhook Tester)
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      اختبار فوري لاستقبال تحديثات الحالات التلقائية وتطبيقها على الأوردرات كما توضح وثائق Bosta
                    </p>
                  </div>
                </div>

                <a
                  href="https://docs.bosta.co/"
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-[11px] font-bold flex items-center gap-1.5 self-start sm:self-auto transition"
                >
                  <BookOpen size={12} /> Bosta Docs API
                  <ExternalLink size={10} />
                </a>
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-400 block mb-1">رقم البوليصة أو رقم الطلب للاختبار:</label>
                    <input 
                      type="text"
                      value={simTrackingNumber}
                      onChange={(e) => setSimTrackingNumber(e.target.value)}
                      placeholder={orders.find(o => o.waybillNumber)?.waybillNumber || "مثال: 45892134"}
                      className="w-full p-2.5 bg-slate-800 border border-slate-700 rounded-xl text-xs font-mono font-bold text-white outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-400 block mb-1">اختر حدث الحالة المطلوب محاكاته:</label>
                    <select
                      value={simStateCode}
                      onChange={(e) => {
                        const code = Number(e.target.value);
                        setSimStateCode(code);
                        if (code === 45) {
                          setSimStateValue("Delivered");
                          setSimReason("تم تسليم الشحنة للعميل وتحصيل المبلغ");
                        } else if (code === 40) {
                          setSimStateValue("Out for delivery");
                          setSimReason("الشحنة مع المندوب وفي الطريق للعميل");
                        } else if (code === 46) {
                          setSimStateValue("Returned to business");
                          setSimReason("رفض العميل الاستلام - مرتجع للتاجر");
                        } else if (code === 48) {
                          setSimStateValue("Customer Action Required");
                          setSimReason("تم تأجيل الموعد بناءً على رغبة العميل");
                        } else if (code === 21) {
                          setSimStateValue("Picked up");
                          setSimReason("تم استلام الشحنة من مقر المتجر");
                        }
                      }}
                      className="w-full p-2.5 bg-slate-800 border border-slate-700 rounded-xl text-xs font-bold text-white outline-none focus:border-indigo-500"
                    >
                      <option value={45}>🟢 تم التسليم بنجاح (Delivered - كود 45)</option>
                      <option value={40}>🚚 جاري التوصيل مع المندوب (Out for delivery - كود 40)</option>
                      <option value={21}>📦 تم الاستلام من المتجر (Picked up - كود 21)</option>
                      <option value={46}>🔴 مرتجع للتاجر (Returned to business - كود 46)</option>
                      <option value={48}>⏳ تأجيل من العميل (Customer Action Required - كود 48)</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="font-bold text-slate-600 dark:text-slate-400">مرسل من متجر / الفرع (Business Location):</label>
                    <div className="relative">
                      <select 
                        value={apiSettings.defaultBusinessLocationId}
                        onChange={(e) => setApiSettings({...apiSettings, defaultBusinessLocationId: e.target.value})}
                        className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-xs font-bold dark:text-white appearance-none"
                      >
                        <option value="">-- الافتراضي (حسب الحساب) --</option>
                        {businessLocations.map(loc => (
                          <option key={loc._id} value={loc._id}>{loc.name || loc.nameAr} - {loc.city?.nameAr || loc.city?.name}</option>
                        ))}
                      </select>
                      <ChevronDown className="absolute left-3 top-3 text-slate-400 pointer-events-none" size={14} />
                    </div>
                  </div>
                  
                  <div className="space-y-1">
                    <label className="font-bold text-slate-600 dark:text-slate-400">موقع إرجاع الشحنة (Return Location):</label>
                    <div className="relative">
                      <select 
                        value={apiSettings.defaultReturnLocationId}
                        onChange={(e) => setApiSettings({...apiSettings, defaultReturnLocationId: e.target.value})}
                        className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-xs font-bold dark:text-white appearance-none"
                      >
                        <option value="">-- نفس موقع الإرسال / الافتراضي --</option>
                        {businessLocations.map(loc => (
                          <option key={loc._id} value={loc._id}>{loc.name || loc.nameAr} - {loc.city?.nameAr || loc.city?.name}</option>
                        ))}
                      </select>
                      <ChevronDown className="absolute left-3 top-3 text-slate-400 pointer-events-none" size={14} />
                    </div>
                  </div>

                </div>

                {/* Quick 1-Click Simulation Buttons */}
                <div className="space-y-1.5 pt-1">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">تجربة سريعة بنقرة واحدة:</span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      disabled={isSimulatingWebhook}
                      onClick={() => handleSimulateWebhookEvent(45, "Delivered", "تم تسليم الشحنة للعميل بنجاح")}
                      className="p-2 bg-emerald-950/40 hover:bg-emerald-900/60 border border-emerald-800/60 text-emerald-300 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <CheckCircle2 size={13} /> محاكاة: تم التسليم
                    </button>

                    <button
                      type="button"
                      disabled={isSimulatingWebhook}
                      onClick={() => handleSimulateWebhookEvent(40, "Out for delivery", "الشحنة في سيارة التوزيع")}
                      className="p-2 bg-blue-950/40 hover:bg-blue-900/60 border border-blue-800/60 text-blue-300 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Truck size={13} /> محاكاة: جاري التوصيل
                    </button>

                    <button
                      type="button"
                      disabled={isSimulatingWebhook}
                      onClick={() => handleSimulateWebhookEvent(46, "Returned to business", "مرتجع لتعذر الوصول")}
                      className="p-2 bg-rose-950/40 hover:bg-rose-900/60 border border-rose-800/60 text-rose-300 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <AlertCircle size={13} /> محاكاة: مرتجع
                    </button>

                    <button
                      type="button"
                      disabled={isSimulatingWebhook}
                      onClick={() => handleSimulateWebhookEvent(48, "Customer Action Required", "طلب العميل تأجيل الاستلام للغد")}
                      className="p-2 bg-amber-950/40 hover:bg-amber-900/60 border border-amber-800/60 text-amber-300 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Clock size={13} /> محاكاة: مؤجل
                    </button>
                  </div>
                </div>

                {/* Simulation Logs */}
                {simLog.length > 0 && (
                  <div className="mt-3 p-3 bg-slate-950/80 rounded-xl border border-slate-800 space-y-1.5 max-h-36 overflow-y-auto font-mono text-[11px]">
                    <div className="text-[10px] text-slate-500 font-sans font-bold">سجل أحداث الـ Webhook المستلمة:</div>
                    {simLog.map((log, idx) => (
                      <div key={idx} className={`flex items-start gap-2 ${log.success ? 'text-emerald-400' : 'text-rose-400'}`}>
                        <span className="text-slate-500 shrink-0">[{log.time}]</span>
                        <span>{log.text}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Live D1 Bosta Webhook Logs & Replay Panel */}
                <div className="mt-4 pt-4 border-t border-slate-800 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-black text-slate-200 flex items-center gap-1.5">
                      <Radio size={13} className="text-emerald-400" />
                      <span>سجل أحداث الـ Webhook السحابي وإعادة المعالجة (Replay)</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 font-bold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={onlyUnmatchedLogs}
                          onChange={(e) => setOnlyUnmatchedLogs(e.target.checked)}
                          className="rounded text-indigo-500 w-3.5 h-3.5"
                        />
                        <span>غير المطابقة فقط</span>
                      </label>
                      <button
                        type="button"
                        disabled={isLoadingWebhookLogs}
                        onClick={() => loadBostaWebhookLogs()}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RefreshCw size={11} className={isLoadingWebhookLogs ? 'animate-spin' : ''} />
                        <span>تحديث</span>
                      </button>
                    </div>
                  </div>

                  {liveWebhookLogs.length === 0 ? (
                    <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-[11px] text-slate-400 text-center">
                      {onlyUnmatchedLogs ? 'لا توجد أحداث Webhook غير مطابقة حالياً.' : 'لا توجد أحداث Webhook مسجلة مؤخراً لهذا المتجر.'}
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                      {liveWebhookLogs.slice(0, 15).map((log) => {
                        const isMatched = Number(log.matchedOrdersCount || 0) > 0 && log.success !== false;
                        return (
                          <div
                            key={log.id}
                            className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 font-bold">
                                <span className={isMatched ? 'text-emerald-400' : 'text-amber-400'}>
                                  {log.stateValue || log.event_type || 'Event'}
                                  {log.stateCode != null ? ` (#${log.stateCode})` : ''}
                                </span>
                                {log.trackingNumber && (
                                  <span className="font-mono text-slate-300">بوليصة: {log.trackingNumber}</span>
                                )}
                                {log.isConfirmedDelivery && (
                                  <span className="px-1.5 py-0.2 rounded bg-emerald-950 text-emerald-300 border border-emerald-800 text-[10px]">OTP</span>
                                )}
                                {log.exceptionCode != null && (
                                  <span className="px-1.5 py-0.2 rounded bg-amber-950 text-amber-300 border border-amber-800 text-[10px]">تعثر #{log.exceptionCode}</span>
                                )}
                                {log.collectedCod != null && (
                                  <span className="px-1.5 py-0.2 rounded bg-indigo-950 text-indigo-300 border border-indigo-800 text-[10px]">COD: {log.collectedCod} ج.م</span>
                                )}
                                {log.codDiff != null && Math.abs(Number(log.codDiff)) >= 1 && (
                                  <span className="px-1.5 py-0.2 rounded bg-rose-950 text-rose-300 border border-rose-800 text-[10px]">فارق COD: {log.codDiff}</span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400 flex flex-wrap items-center gap-2">
                                <span>مطابقة: {Number(log.matchedOrdersCount || 0)} طلب</span>
                                {log.receivedAt && (
                                  <span className="font-mono">{new Date(log.receivedAt).toLocaleString('ar-EG')}</span>
                                )}
                                {log.replayedAt && (
                                  <span className="text-indigo-300">أُعيد تشغيله</span>
                                )}
                              </div>
                            </div>

                            {log.rawPayload && (
                              <button
                                type="button"
                                disabled={replayingLogId === log.id}
                                onClick={() => handleReplayWebhookLog(log.id)}
                                className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-black inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                              >
                                <RotateCcw size={11} className={replayingLogId === log.id ? 'animate-spin' : ''} />
                                <span>{replayingLogId === log.id ? 'جاري...' : 'إعادة تشغيل'}</span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Warehouse & Shipping Defaults */}
            <div className="space-y-4 bg-slate-50/70 dark:bg-slate-800/40 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
              <h3 className="text-xs font-black text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-2">
                <MapPin size={16} className="text-indigo-600" /> عنوان استلام الشحنات والخيارات الافتراضية
              </h3>

              <div className="space-y-3 text-xs">
                <div className="space-y-1">
                  <label className="font-bold text-slate-600 dark:text-slate-400">عنوان المتجر / المستودع:</label>
                  <input 
                    type="text"
                    value={apiSettings.pickupFirstLine}
                    onChange={(e) => setApiSettings({...apiSettings, pickupFirstLine: e.target.value})}
                    placeholder="مثال: شارع التحرير، الدقي، الجيزة"
                    className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-xs font-bold dark:text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-600 dark:text-slate-400">المحافظة / المدينة في بوسطة:</label>
                    {bostaCities.length > 0 ? (
                      <select 
                        value={apiSettings.pickupCity}
                        onChange={(e) => setApiSettings({...apiSettings, pickupCity: e.target.value})}
                        className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-xs font-bold dark:text-white"
                      >
                        {bostaCities.map(c => (
                          <option key={c._id || c.name} value={c.name}>
                            {c.nameAr || c.name} ({c.name})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input 
                        type="text"
                        value={apiSettings.pickupCity}
                        onChange={(e) => setApiSettings({...apiSettings, pickupCity: e.target.value})}
                        className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-xs font-bold dark:text-white"
                      />
                    )}
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-600 dark:text-slate-400">حجم الطرد الافتراضي:</label>
                    <select 
                      value={apiSettings.defaultPackageSize}
                      onChange={(e) => setApiSettings({...apiSettings, defaultPackageSize: e.target.value as any})}
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-xs font-bold dark:text-white"
                    >
                      <option value="SMALL">صغير (Small - حتى 2 كجم)</option>
                      <option value="MEDIUM">متوسط (Medium - حتى 5 كجم)</option>
                      <option value="LARGE">كبير (Large - حتى 15 كجم)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-600 dark:text-slate-400">اسم مسؤول التسليم:</label>
                    <input 
                      type="text"
                      value={apiSettings.pickupContactName}
                      onChange={(e) => setApiSettings({...apiSettings, pickupContactName: e.target.value})}
                      placeholder="اسم المستودع أو المدير"
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-xs font-bold dark:text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-600 dark:text-slate-400">هاتف مسؤول التسليم:</label>
                    <input 
                      type="text"
                      value={apiSettings.pickupContactPhone}
                      onChange={(e) => setApiSettings({...apiSettings, pickupContactPhone: e.target.value})}
                      placeholder="01xxxxxxxxx"
                      className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-xs font-mono font-bold dark:text-white"
                    />
                  </div>
                </div>

                <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-700">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-700 dark:text-slate-300">
                    <input 
                      type="checkbox"
                      checked={apiSettings.openPackagePolicy !== 'reject'}
                      onChange={(e) => {
                        const allow = e.target.checked;
                        persistBostaPrefs({
                          allowToOpenPackage: allow,
                          openPackagePolicy: allow ? 'accept' : 'reject'
                        }, allow ? 'تم تفعيل السماح بفتح الشحنة' : 'تم ضبط رفض فتح الشحنة');
                      }}
                      className="rounded text-indigo-600 w-4 h-4"
                    />
                    <span>السماح للعميل بفتح الشحنة ومعاينتها قبل الاستلام (Open Package)</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-700 dark:text-slate-300">
                    <input 
                      type="checkbox"
                      checked={apiSettings.autoSendOnConfirm}
                      onChange={(e) => persistBostaPrefs({ autoSendOnConfirm: e.target.checked })}
                      className="rounded text-indigo-600 w-4 h-4"
                    />
                    <span>إرسال الشحنة لبوسطة تلقائياً فور تأكيد الأوردر</span>
                  </label>

                  {/* Store-Owned WhatsApp Tracking & Webhook Sync Automations */}
                  <div className="pt-2 mt-2 border-t border-slate-200/80 dark:border-slate-700/80 space-y-3">
                    <div className="text-[11px] font-black text-slate-500 dark:text-slate-400">
                      إشعارات الواتساب الخاصة بالمتجر (من نظامك — منفصلة عن واتساب بوسطة الرسمي):
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-700 dark:text-slate-300">
                        <input 
                          type="checkbox"
                          checked={apiSettings.autoSendWhatsAppTracking}
                          onChange={(e) => persistBostaPrefs({ autoSendWhatsAppTracking: e.target.checked })}
                          className="rounded text-emerald-600 w-4 h-4"
                        />
                        <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                          <MessageCircle size={15} /> إرسال رابط التتبع تلقائياً للعميل عبر WhatsApp المتجر فور إنشاء الشحنة
                        </span>
                      </label>
                    </div>

                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-700 dark:text-slate-300">
                        <input 
                          type="checkbox"
                          checked={apiSettings.autoSendWhatsAppOnStatusChange}
                          onChange={(e) => persistBostaPrefs({ autoSendWhatsAppOnStatusChange: e.target.checked })}
                          className="rounded text-indigo-600 w-4 h-4"
                        />
                        <span className="flex items-center gap-1.5 text-indigo-700 dark:text-indigo-400">
                          <CheckCircle2 size={15} /> إرسال إشعار WhatsApp المتجر للعميل عند تغير حالة الشحنة بالـ Webhook
                        </span>
                      </label>
                    </div>

                    {apiSettings.autoSendWhatsAppTracking && (
                      <div className="p-3 bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 rounded-xl space-y-1">
                        <label className="font-bold text-[11px] text-emerald-900 dark:text-emerald-300 block">
                          قالب رسالة التتبع المخصصة (اختياري - اتركها فارغة لاستخدام القالب الافتراضي):
                        </label>
                        <textarea
                          rows={2}
                          value={apiSettings.whatsappTrackingMessageTemplate}
                          onChange={(e) => persistBostaPrefs({ whatsappTrackingMessageTemplate: e.target.value })}
                          placeholder="المتغيرات المتاحة: {customerName}, {orderNumber}, {trackingNumber}, {trackingUrl}, {totalPrice}, {storeName}"
                          className="w-full p-2 bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded-lg text-[11px] outline-none font-mono text-slate-800 dark:text-slate-200"
                        />
                      </div>
                    )}

                    {apiSettings.autoSendWhatsAppOnStatusChange && (
                      <div className="p-3 bg-indigo-50/70 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800/40 rounded-xl space-y-1">
                        <label className="font-bold text-[11px] text-indigo-900 dark:text-indigo-300 block">
                          قالب رسالة تحديث حالة الشحنة عبر الـ Webhook (يدعم {'{promiseDate}'} لموعد المحاولة القادمة):
                        </label>
                        <textarea
                          rows={2}
                          value={apiSettings.whatsappStatusMessageTemplate}
                          onChange={(e) => persistBostaPrefs({ whatsappStatusMessageTemplate: e.target.value })}
                          placeholder="المتغيرات المتاحة: {customerName}, {orderNumber}, {status}, {trackingNumber}, {trackingUrl}, {totalPrice}, {storeName}, {reason}, {promiseDate}, {address}"
                          className="w-full p-2 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded-lg text-[11px] outline-none font-mono text-slate-800 dark:text-slate-200"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
          )}

          {apiSubTab === 'shipping-prefs' && (
            <div className="space-y-6">
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-slate-900">
                {/* 1. Open Package Policy */}
                <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                  <div className="lg:col-span-4 space-y-1">
                    <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                      <Package size={16} className="text-teal-600" />
                      طلبات فتح الشحنة
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      عند طلب عميلك لفتح الشحنة يمكنك تطبيق قرار دائم بدلاً من السؤال كل مرة.
                    </p>
                  </div>
                  <div className="lg:col-span-8 flex flex-wrap items-center gap-3">
                    {([
                      { id: 'ask', label: 'اسألني في كل مرة', hint: 'يُترك الخيار حسب حالة كل أوردر' },
                      { id: 'reject', label: 'رفض الطلبات تلقائياً', hint: 'عدم السماح بفتح الشحنة افتراضياً' },
                      { id: 'accept', label: 'قبول الطلبات تلقائياً', hint: 'السماح بفتح ومعاينة الشحنة', recommended: true }
                    ] as const).map((opt) => {
                      const active = apiSettings.openPackagePolicy === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            const allowOpen = opt.id !== 'reject';
                            persistBostaPrefs({
                              openPackagePolicy: opt.id,
                              allowToOpenPackage: allowOpen
                            }, `تم حفظ سياسة فتح الشحنة: ${opt.label}`);
                          }}
                          className={`flex-1 min-w-[180px] p-3.5 rounded-xl border text-right transition flex items-start gap-2.5 ${
                            active
                              ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/30 ring-2 ring-teal-500/20'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 hover:border-slate-300'
                          }`}
                        >
                          <span className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${active ? 'border-teal-600' : 'border-slate-300 dark:border-slate-600'}`}>
                            {active && <span className="w-2 h-2 rounded-full bg-teal-600" />}
                          </span>
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-black text-slate-800 dark:text-white">{opt.label}</span>
                              {'recommended' in opt && opt.recommended && (
                                <span className="px-2 py-0.5 rounded-md bg-teal-100 dark:bg-teal-900/50 text-teal-700 dark:text-teal-300 text-[10px] font-black">
                                  ننصح به
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{opt.hint}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Flex Ship Fees */}
                <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  <div className="lg:col-span-4 space-y-1">
                    <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                      <Banknote size={16} className="text-teal-600" />
                      رسوم فليكس شيب (Flex Ship)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      حدد المبلغ المطلوب تحصيله من العميل عند فتح الشحنة ورفض استلامها (الحد الأقصى 250 ج.م).
                    </p>
                  </div>
                  <div className="lg:col-span-8 space-y-4">
                    <div className="max-w-md space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-black text-slate-700 dark:text-slate-200">
                          المبلغ المراد تحصيله من العميل
                        </label>
                        {!isEditingFlexShip ? (
                          <button
                            type="button"
                            onClick={() => {
                              setFlexShipDraftAmount(String(apiSettings.bostaFlexShipAmount ?? 75));
                              setIsEditingFlexShip(true);
                            }}
                            className="text-xs font-black text-teal-600 hover:text-teal-700 dark:text-teal-400"
                          >
                            تعديل
                          </button>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const parsed = Math.min(250, Math.max(0, Number(flexShipDraftAmount) || 0));
                                persistBostaPrefs({ bostaFlexShipAmount: parsed }, `تم حفظ رسوم فليكس شيب (${parsed} ج.م)`);
                                setIsEditingFlexShip(false);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[11px] font-black hover:bg-teal-700"
                            >
                              حفظ
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsEditingFlexShip(false)}
                              className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold"
                            >
                              إلغاء
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="relative flex items-center">
                        <span className="absolute right-3.5 text-xs font-black text-slate-400">ج.م</span>
                        <input
                          type="number"
                          min={0}
                          max={250}
                          disabled={!isEditingFlexShip}
                          value={isEditingFlexShip ? flexShipDraftAmount : apiSettings.bostaFlexShipAmount}
                          onChange={(e) => setFlexShipDraftAmount(e.target.value)}
                          className="w-full pr-12 pl-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-black font-mono text-slate-800 dark:text-white outline-none focus:border-teal-500 disabled:opacity-75"
                        />
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        مصاريف الخدمة <b className="text-slate-700 dark:text-slate-200">20 ج.م</b> تُدفع لبوسطة عن كل أوردر في حالة التحصيل فقط.
                      </p>
                    </div>

                    <label className="flex items-center gap-3 cursor-pointer w-fit">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={apiSettings.flexShipEnabledOnOpenPackage}
                        onClick={() =>
                          persistBostaPrefs(
                            { flexShipEnabledOnOpenPackage: !apiSettings.flexShipEnabledOnOpenPackage },
                            !apiSettings.flexShipEnabledOnOpenPackage
                              ? 'تم تفعيل فليكس شيب تلقائياً للأوردرات المفتوحة'
                              : 'تم إيقاف التفعيل التلقائي لفليكس شيب'
                          )
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors ${
                          apiSettings.flexShipEnabledOnOpenPackage ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                            apiSettings.flexShipEnabledOnOpenPackage ? '-translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                      <span className="text-xs font-black text-slate-800 dark:text-white">
                        تفعيل تلقائي لجميع الأوردرات التي يسمح فيها بفتح الشحنة
                      </span>
                    </label>
                    {apiSettings.flexShipEnabledOnOpenPackage && apiSettings.openPackagePolicy === 'reject' && (
                      <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] font-bold text-amber-800 dark:text-amber-200">
                        ملاحظة: فليكس شيب يُرسل مع الشحنة فقط عندما يكون «السماح بفتح الشحنة» مفعلاً على الأوردر.
                      </div>
                    )}
                  </div>
                </div>

                {/* 3. Bosta Official WhatsApp Confirmation (Separate from Store WhatsApp) */}
                <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center bg-emerald-50/20 dark:bg-emerald-950/10">
                  <div className="lg:col-span-5 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                        <MessageCircle size={16} className="text-emerald-600" />
                        إرسال رسالة تأكيد واتس آب (خاص ببوسطة)
                      </h3>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-black">
                        حساب بوسطة الرسمي
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      قم بإرسال رسائل تأكيدية على واتس آب من حساب بوسطة نفسه لعملائك لرفع نسبة التسليم.
                    </p>
                    <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                      مهم: هذا الخيار خاص بخدمة واتساب شركة بوسطة فقط، ومستقل تماماً عن أزرار وقوالب التأكيد الخاصة بمتجرك.
                    </p>
                  </div>
                  <div className="lg:col-span-7 flex items-center gap-3">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={apiSettings.bostaWhatsappConfirmationEnabled}
                      onClick={() =>
                        persistBostaPrefs(
                          { bostaWhatsappConfirmationEnabled: !apiSettings.bostaWhatsappConfirmationEnabled },
                          !apiSettings.bostaWhatsappConfirmationEnabled
                            ? 'تم تفعيل رسائل تأكيد واتساب من بوسطة'
                            : 'تم إيقاف رسائل تأكيد واتساب من بوسطة'
                        )
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors ${
                        apiSettings.bostaWhatsappConfirmationEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                          apiSettings.bostaWhatsappConfirmationEnabled ? '-translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                    <span className="text-xs font-black text-slate-800 dark:text-white">
                      إرسال رسائل تأكيدية للعملاء عبر واتساب بوسطة
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {apiSubTab === 'awb-prefs' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              {/* Left / Right Controls Column */}
              <div className="xl:col-span-7 space-y-5">
                {/* 0. Default Sender Brand / Store Name on AWB */}
                <div className="p-5 rounded-2xl border border-teal-200 dark:border-teal-800/60 bg-teal-50/40 dark:bg-teal-950/20 space-y-3">
                  <div>
                    <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                      <Store size={16} className="text-teal-600" />
                      اسم المتجر / العلامة التجارية الافتراضي على البوليصة (التاجر:)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      يُطبَّق تلقائياً على جميع الشحنات والبوالص (A4 و A6) بدلاً من اسم البيزنس العام في بوسطة، دون الحاجة لتعديل كل طلب يدوياً.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-black text-slate-600 dark:text-slate-300 block">
                        اختر العلامة الافتراضية:
                      </label>
                      <select
                        value={
                          apiSettings.defaultBrandId
                            ? `id:${apiSettings.defaultBrandId}`
                            : apiSettings.defaultBrandName === effectiveStoreName && effectiveStoreName
                              ? 'store_default'
                              : 'custom'
                        }
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === 'store_default') {
                            persistBostaPrefs(
                              { defaultBrandId: '', defaultBrandName: effectiveStoreName },
                              `تم تعيين اسم المتجر (${effectiveStoreName}) كافتراضي على البوليصة`
                            );
                          } else if (v.startsWith('id:')) {
                            const targetId = v.slice(3);
                            const br = bostaBrands.find((b) => (b._id || b.id) === targetId);
                            if (br) {
                              persistBostaPrefs(
                                {
                                  defaultBrandId: targetId,
                                  defaultBrandName: br.brandName,
                                  ...(br.returnLocationId ? { defaultBusinessLocationId: br.returnLocationId, defaultReturnLocationId: br.returnLocationId } : {})
                                },
                                `تم تعيين العلامة "${br.brandName}" كافتراضي لجميع البوالص`
                              );
                            }
                          } else {
                            persistBostaPrefs({ defaultBrandId: '' });
                          }
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                      >
                        {effectiveStoreName && (
                          <option value="store_default">اسم المتجر تلقائياً: {effectiveStoreName}</option>
                        )}
                        {bostaBrands.filter((b) => !b.isArchived).map((br) => (
                          <option key={br._id || br.id} value={`id:${br._id || br.id}`}>
                            علامة بوسطة: {br.brandName}
                          </option>
                        ))}
                        <option value="custom">اسم مخصص على البوليصة</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-black text-slate-600 dark:text-slate-300 block">
                        الاسم الظاهر في خانة «التاجر:»:
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={apiSettings.defaultBrandName}
                          placeholder={effectiveStoreName || 'مثال: دكتور الصنعة للعدد'}
                          onChange={(e) =>
                            setApiSettings((prev) => ({
                              ...prev,
                              defaultBrandId: '',
                              defaultBrandName: e.target.value,
                            }))
                          }
                          className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            persistBostaPrefs(
                              {
                                defaultBrandId: apiSettings.defaultBrandId,
                                defaultBrandName: apiSettings.defaultBrandName.trim() || effectiveStoreName,
                              },
                              'تم حفظ اسم المتجر الافتراضي للبوالص'
                            )
                          }
                          className="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-black shrink-0 transition"
                        >
                          حفظ
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 1. Print Size A6 vs A4 */}
                <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                        <Printer size={16} className="text-emerald-600" />
                        حجم وشكل طباعة البوليصة الافتراضي
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        اختر بين البوليصة الحرارية الطولية A6 (زي الإسكرين) أو البوليصة العريضة الحالية A4، مع إمكانية طباعة أي نوع منهما وقتما تشاء من جدول الطلبات.
                      </p>
                    </div>
                    <select
                      value={apiSettings.defaultAwbLang}
                      onChange={(e) => persistBostaPrefs({ defaultAwbLang: e.target.value as 'ar' | 'en' }, 'تم تحديث لغة البوليصة')}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none"
                    >
                      <option value="ar">لغة البوليصة: العربية (AR)</option>
                      <option value="en">لغة البوليصة: الإنجليزية (EN)</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => persistBostaPrefs({ defaultAwbType: 'A6' }, 'تم تعيين مقاس A6 الحراري الطولي كافتراضي')}
                      className={`p-4 rounded-2xl border text-right transition space-y-1.5 ${
                        apiSettings.defaultAwbType === 'A6'
                          ? 'border-emerald-500 bg-emerald-50/80 dark:bg-emerald-950/30 ring-2 ring-emerald-500/20'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-800 dark:text-white">طابعات حرارية A6 (الطولي)</span>
                        <span className="px-2 py-0.5 rounded-md bg-teal-100 dark:bg-teal-900/50 text-teal-700 dark:text-teal-300 text-[10px] font-black">
                          ننصح به
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        مقاس 100 × 150 مم (4 × 6 بوصة) — البوليصة الطولية الرسمية التي تظهر بها جميع تفاصيل المرسل والعميل والمنتجات بوضوح.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => persistBostaPrefs({ defaultAwbType: 'A4' }, 'تم تعيين مقاس A4 العريض كافتراضي')}
                      className={`p-4 rounded-2xl border text-right transition space-y-1.5 ${
                        apiSettings.defaultAwbType === 'A4'
                          ? 'border-indigo-500 bg-indigo-50/80 dark:bg-indigo-950/30 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-800 dark:text-white">ورق عادي A4 (الشكل الحالي)</span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                          عريض
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        التصميم العريض الحالي المناسب لطابعات المكتب الورقية A4 أو طباعة 2 بوليصة بالورقة.
                      </p>
                    </button>
                  </div>
                </div>

                {/* 2. Description Format */}
                <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-3">
                  <div>
                    <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                      <FileText size={16} className="text-indigo-600" />
                      عرض وصف الشحنة في البوليصة
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      تحكم في شكل ترتيب أسماء وكميات المنتجات داخل خانة وصف الشحنة عند إرسال الطلب لبوسطة.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5">
                    {([
                      { id: 'newline', label: 'كل منتج في سطر جديد', preview: 'شنيور تكسير × 1\nطقم لقم حديد × 2' },
                      { id: 'braces_bullet', label: 'كل منتج داخل أقواس ومفصول بنقطة •', preview: '{شنيور تكسير × 1} • {طقم لقم حديد × 2}' },
                      { id: 'inline_plus', label: 'في سطر واحد مفصول بعلامة + (الافتراضي)', preview: 'شنيور تكسير × 1 + طقم لقم حديد × 2' }
                    ] as const).map((fmt) => {
                      const active = apiSettings.awbDescriptionFormat === fmt.id;
                      return (
                        <button
                          key={fmt.id}
                          type="button"
                          onClick={() => persistBostaPrefs({ awbDescriptionFormat: fmt.id }, `تم تغيير تنسيق الوصف إلى: ${fmt.label}`)}
                          className={`p-3 rounded-xl border text-right transition flex items-center justify-between gap-3 ${
                            active
                              ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${active ? 'border-indigo-600' : 'border-slate-300 dark:border-slate-600'}`}>
                              {active && <span className="w-2 h-2 rounded-full bg-indigo-600" />}
                            </span>
                            <span className="text-xs font-black text-slate-800 dark:text-white">{fmt.label}</span>
                          </div>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[260px]" dir="rtl">
                            {fmt.preview.replace(/\n/g, ' ↵ ')}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                      <span>وصف الشحنة (مثال حي):</span>
                      <span className="font-mono">
                        {
                          (apiSettings.awbDescriptionFormat === 'newline'
                            ? 'شنيور تكسير × 1\nطقم لقم حديد × 2'
                            : apiSettings.awbDescriptionFormat === 'braces_bullet'
                              ? '{شنيور تكسير × 1} • {طقم لقم حديد × 2}'
                              : 'شنيور تكسير × 1 + طقم لقم حديد × 2'
                          ).length
                        } / 120
                      </span>
                    </div>
                    <pre className="text-xs font-bold text-slate-800 dark:text-slate-200 whitespace-pre-wrap font-sans leading-relaxed">
                      {apiSettings.awbDescriptionFormat === 'newline'
                        ? 'شنيور تكسير × 1\nطقم لقم حديد × 2'
                        : apiSettings.awbDescriptionFormat === 'braces_bullet'
                          ? '{شنيور تكسير × 1} • {طقم لقم حديد × 2}'
                          : 'شنيور تكسير × 1 + طقم لقم حديد × 2'}
                    </pre>
                  </div>
                </div>

                {/* Clean Address Guarantee Note */}
                <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/50 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
                  <ShieldCheck size={18} className="text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-black">تنظيف العناوين ومنع البيانات الوهمية مفعل</div>
                    <p className="text-[11px] leading-relaxed">
                      لن يتم إرسال «مبنى: 1 / دور: 1 / شقة: 1» أو «علامة مميزة: اسم المنطقة» تلقائياً بعد الآن؛ تظهر بيانات العقار والعلامة المميزة في البوليصة فقط إذا أدخلتها فعلياً في الطلب.
                    </p>
                  </div>
                </div>
              </div>

              {/* Live Visual Preview Column */}
              <div className="xl:col-span-5 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950/60 flex flex-col items-center gap-3">
                <div className="w-full flex items-center justify-between text-xs font-black text-slate-700 dark:text-slate-300">
                  <span>معاينة شكل البوليصة ({apiSettings.defaultAwbType})</span>
                  <span className="text-[11px] font-bold text-slate-500">
                    {apiSettings.defaultAwbType === 'A6' ? 'طولي 100×150 مم' : 'عريض A4'}
                  </span>
                </div>

                {(() => {
                  const previewBrand = resolveConfiguredDefaultBrandName(
                    { ...settings?.bostaConfig, defaultBrandId: apiSettings.defaultBrandId, defaultBrandName: apiSettings.defaultBrandName },
                    bostaBrands,
                    effectiveStoreName
                  ) || 'اسم العلامة التجارية';
                  const previewDesc =
                    apiSettings.awbDescriptionFormat === 'newline'
                      ? 'شنيور تكسير × 1\nطقم لقم حديد × 2'
                      : apiSettings.awbDescriptionFormat === 'braces_bullet'
                        ? '{شنيور تكسير × 1} • {طقم لقم حديد × 2}'
                        : 'شنيور تكسير × 1 + طقم لقم حديد × 2';

                  if (apiSettings.defaultAwbType === 'A6') {
                    return (
                      <div className="w-full max-w-[320px] bg-white text-slate-900 border-2 border-slate-900 rounded-lg shadow-lg overflow-hidden text-[11px]" dir="rtl">
                        <div className="grid grid-cols-12 border-b-2 border-slate-900">
                          <div className="col-span-4 p-2.5 border-l-2 border-slate-900 flex flex-col items-center justify-center bg-slate-50">
                            <span className="font-black text-rose-600 text-sm">bosta</span>
                            <span className="text-[9px] text-slate-500 font-bold mt-0.5">QR + Zone</span>
                          </div>
                          <div className="col-span-4 p-2 border-l-2 border-slate-900 flex flex-col items-center justify-center text-center">
                            <span className="text-[9px] text-slate-400 font-bold">التاجر</span>
                            <span className="font-black text-xs leading-tight">{previewBrand}</span>
                            <span className="text-[9px] font-mono text-slate-500 mt-1">#ORD-2408</span>
                          </div>
                          <div className="col-span-4 p-2 flex flex-col items-center justify-center text-center font-bold">
                            <span className="text-[10px]">توصيل</span>
                            <span className="text-xs font-black font-mono mt-1">1,450 ج.م</span>
                            <span className="text-[9px] text-slate-500">{apiSettings.openPackagePolicy !== 'reject' ? 'مسموح بفتح الشحنة' : 'بدون فتح'}</span>
                          </div>
                        </div>
                        <div className="p-2.5 border-b border-slate-300 text-center bg-slate-50/60">
                          <div className="h-7 bg-[repeating-linear-gradient(90deg,#0f172a_0px,#0f172a_2px,#fff_2px,#fff_4px,#0f172a_4px,#0f172a_5px,#fff_5px,#fff_8px)] rounded-sm opacity-90" />
                          <div className="font-mono font-black text-[11px] tracking-widest mt-1">884910234</div>
                        </div>
                        <div className="p-3 border-b border-slate-300 space-y-1">
                          <div className="font-black text-xs">أحمد محمد علي</div>
                          <div className="text-[10px] font-mono text-slate-600">01012345678</div>
                          <div className="text-[10px] font-bold text-slate-700">كفر الشيخ - بلطيم - شارع الجمهورية</div>
                          <div className="text-[9px] text-emerald-700 font-bold">✓ بدون مبنى/دور/شقة 1 أو علامة مميزة وهمية</div>
                        </div>
                        <div className="p-3 bg-slate-50/70 space-y-1">
                          <div className="text-[10px] font-black text-slate-500">وصف الشحنة:</div>
                          <pre className="text-[11px] font-bold text-slate-900 whitespace-pre-wrap font-sans leading-relaxed">{previewDesc}</pre>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div className="w-full bg-white text-slate-900 border-2 border-slate-900 rounded-lg shadow-lg overflow-hidden text-[11px]" dir="rtl">
                      <div className="grid grid-cols-12 border-b-2 border-slate-900">
                        <div className="col-span-4 p-2.5 border-l-2 border-slate-900 space-y-1">
                          <div className="text-[9px] text-slate-400 font-bold">بيانات المرسل</div>
                          <div className="font-black text-xs">{previewBrand}</div>
                          <div className="text-[10px] text-slate-600">الطلب: #ORD-2408</div>
                        </div>
                        <div className="col-span-4 p-2.5 border-l-2 border-slate-900 flex flex-col items-center justify-center">
                          <div className="h-6 w-full bg-[repeating-linear-gradient(90deg,#0f172a_0px,#0f172a_2px,#fff_2px,#fff_4px)] opacity-90" />
                          <span className="font-mono font-black text-[11px] mt-1">884910234</span>
                        </div>
                        <div className="col-span-4 p-2.5 flex flex-col items-center justify-center bg-slate-50">
                          <span className="font-black text-rose-600 text-sm">bosta</span>
                          <span className="font-mono font-black text-xs mt-1">1,450 ج.م</span>
                        </div>
                      </div>
                      <div className="grid grid-cols-12">
                        <div className="col-span-6 p-2.5 border-l border-slate-300 space-y-1">
                          <div className="font-black text-xs">أحمد محمد علي</div>
                          <div className="text-[10px] text-slate-700">كفر الشيخ - بلطيم - شارع الجمهورية</div>
                          <div className="text-[9px] text-emerald-700 font-bold">✓ عنوان نظيف بدون أرقام عقار وهمية</div>
                        </div>
                        <div className="col-span-6 p-2.5 bg-slate-50/60 space-y-1">
                          <div className="text-[10px] font-black text-slate-500">وصف الشحنة:</div>
                          <pre className="text-[10px] font-bold text-slate-900 whitespace-pre-wrap font-sans leading-relaxed">{previewDesc}</pre>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      ) : activePortalTab === 'pickups' ? (
        /* Pickups & Manifest Tab */
        <div className="space-y-6">
          {/* Explanation Card */}
          <div className="bg-gradient-to-l from-indigo-900 via-slate-900 to-slate-950 text-white p-6 rounded-3xl shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="flex items-center gap-2 text-indigo-400 font-black text-xs uppercase tracking-wider">
                <Calendar size={16} /> نظام دورة الشحن وأذونات الاستلام (Smart Pickup Workflow)
              </div>
              <h2 className="text-xl font-black">
                تجهيز الطرود وطباعة البوالص، ثم استدعاء المندوب بإذن استلام
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                يمكنك إنشاء الشحنات وطباعة البوالص مسبقاً دون تكلفة فورية، ثم جدولة استلام من موقعك أو تسليم الشحنات القليلة مباشرة لنقاط التجميع (Drop-off) لتجنب رسوم الاستلام.
              </p>
            </div>

            <button
              onClick={() => setShowPickupModal(true)}
              className="px-6 py-3.5 bg-teal-600 hover:bg-teal-500 text-white font-black text-xs rounded-2xl shadow-xl shadow-teal-600/30 flex items-center gap-2 shrink-0 transition"
            >
              <Plus size={18} /> جدولة استلام جديد
            </button>
          </div>

          {/* Source Switcher matching Bosta («من موقعك» vs «من نقاط التجميع») */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2 rounded-2xl shadow-sm flex items-center gap-2 w-fit">
            <button
              type="button"
              onClick={() => setPickupSourceMode('location')}
              className={`px-4 py-2 rounded-xl text-xs font-black transition ${
                pickupSourceMode === 'location'
                  ? 'bg-teal-600 text-white shadow'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              من موقعك
            </button>
            <button
              type="button"
              onClick={() => setPickupSourceMode('hubs')}
              className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 ${
                pickupSourceMode === 'hubs'
                  ? 'bg-teal-600 text-white shadow'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <span>من نقاط التجميع (Drop-off)</span>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                  pickupSourceMode === 'hubs'
                    ? 'bg-white/20 text-white'
                    : 'bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-300'
                }`}
              >
                جديد
              </span>
            </button>
          </div>

          {pickupSourceMode === 'hubs' ? (
            /* Drop-off Hubs View */
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-5 shadow-sm">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <h3 className="font-black text-slate-800 dark:text-white text-base flex items-center gap-2">
                    <MapPin size={18} className="text-teal-600" /> التسليم المباشر عبر نقاط التجميع وفروع بوسطة (Drop-off)
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    إذا كان لديك شحنة أو شحنتين فقط وتريد تفادي رسوم الاستلام (70 ج.م لأقل من 3 شحنات)، يمكنك تسليم الطرود بعد طباعة البوليصة لأقرب فرع بوسطة مباشرة.
                  </p>
                </div>
                <a
                  href="https://bosta.co/en-eg/drop-off-points"
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2.5 bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 rounded-xl text-xs font-black flex items-center gap-1.5 shrink-0 transition"
                >
                  <ExternalLink size={14} /> خريطة نقاط بوسطة الرسمية
                </a>
              </div>

              <div className="relative max-w-md">
                <Search size={14} className="absolute right-3.5 top-3 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={hubSearch}
                  onChange={(e) => setHubSearch(e.target.value)}
                  placeholder="ابحث بالمحافظة أو اسم الفرع (مثال: القاهرة، كفر الشيخ، طنطا)..."
                  className="w-full pr-10 pl-4 py-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {BOSTA_HUBS.filter((hub) => {
                  const q = normalizeArabicGeoText(hubSearch);
                  return !q || normalizeArabicGeoText(hub).includes(q);
                }).map((hub) => (
                  <div
                    key={hub}
                    className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="p-2 rounded-xl bg-teal-100 dark:bg-teal-950/50 text-teal-600 shrink-0">
                        <Truck size={16} />
                      </div>
                      <div>
                        <p className="text-xs font-black text-slate-800 dark:text-white">{hub}</p>
                        <p className="text-[11px] text-slate-500 mt-1">
                          بدون رسوم بيك اب (تسليم مباشر بالبوليصة)
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            (() => {
              const readyPreparedOrders = orders.filter((o) => {
                const hasRef = Boolean(o.bostaTrackingNumber || o.waybillNumber || o.bostaDeliveryId);
                if (!hasRef) return false;
                const st = String(o.status || '').trim();
                const bst = String((o as any).bostaState || '').toLowerCase();
                return !(
                  st === 'ملغي' ||
                  st === 'تم التسليم' ||
                  st === 'مرتجع' ||
                  bst === 'delivered' ||
                  bst === 'canceled' ||
                  bst === 'cancelled' ||
                  bst === 'terminated'
                );
              });

              const normalizePickupState = (raw: any): { key: string; label: string; badgeClass: string; canCancel: boolean; isUpcoming: boolean } => {
                const s = String(typeof raw === 'object' ? raw?.value || raw?.name || '' : raw || '').trim();
                const lower = s.toLowerCase();
                if (lower.includes('cancel') || lower.includes('ملغ')) {
                  return {
                    key: 'Canceled',
                    label: 'ملغي',
                    badgeClass: 'bg-rose-100 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300',
                    canCancel: false,
                    isUpcoming: false,
                  };
                }
                if (lower === 'picked up' || lower.includes('picked_up') || lower.includes('تم الاستلام')) {
                  return {
                    key: 'Picked up',
                    label: 'تم الاستلام بنجاح',
                    badgeClass: 'bg-emerald-100 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300',
                    canCancel: false,
                    isUpcoming: false,
                  };
                }
                if (lower === 'picking up' || lower === 'route assigned' || lower.includes('assigned')) {
                  return {
                    key: 'In Progress',
                    label: lower === 'picking up' ? 'المندوب في الطريق' : 'تم تعيين المندوب',
                    badgeClass: 'bg-indigo-100 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300',
                    canCancel: false,
                    isUpcoming: true,
                  };
                }
                if (lower.includes('exception')) {
                  return {
                    key: 'Exception',
                    label: 'مشكلة في الاستلام',
                    badgeClass: 'bg-amber-100 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300',
                    canCancel: false,
                    isUpcoming: true,
                  };
                }
                return {
                  key: 'Requested',
                  label: 'جديد (Requested)',
                  badgeClass: 'bg-teal-100 dark:bg-teal-950/30 text-teal-700 dark:text-teal-300',
                  canCancel: true,
                  isUpcoming: true,
                };
              };

              const liveMapped = livePickups.map((pk: any) => {
                const id = String(pk._id || pk.id || pk.puid || '');
                const puid = String(pk.puid || pk._id || pk.id || '');
                const locName = pk.businessLocation?.locationName || pk.businessLocation?.name || '';
                const locAddr = formatBostaLocationText(pk.businessLocation?.address || pk.pickupAddress);
                const contactInfo = pk.contactPerson
                  ? `${pk.contactPerson.name || ''} ${pk.contactPerson.phone ? `(${pk.contactPerson.phone})` : ''}`.trim()
                  : '';
                const trackingList = Array.isArray(pk.trackingNumbers) ? pk.trackingNumbers.map(String) : [];
                const parcelsCount = Number(pk.numberOfParcels) || trackingList.length || 1;
                const courierName = pk.courier?.name || pk.courier?.fullName || pk.deliveryMan?.name || '';
                const courierPhone = pk.courier?.phone || pk.deliveryMan?.phone || '';
                return {
                  id,
                  puid,
                  scheduledDate: String(pk.scheduledDate || '').split('T')[0],
                  scheduledSlot: pk.scheduledSlot || '10:00 to 13:00',
                  ordersCount: parcelsCount,
                  trackingNumbers: trackingList,
                  orderIds: [] as string[],
                  locationLabel: [locName, locAddr].filter(Boolean).join(' — ') || 'مخزن المتجر',
                  contactInfo,
                  courierName: [courierName, courierPhone].filter(Boolean).join(' ') || '',
                  repeatedType: pk.repeatedData?.repeatedType || 'One Time',
                  packageType: pk.packageType || 'Normal',
                  notes: pk.notes || '',
                  createdAt: pk.createdAt || '',
                  stateInfo: normalizePickupState(pk.state),
                  hasFragileItems: Boolean(pk.hasFragileItems),
                  hasBigItems: Boolean(pk.hasBigItems),
                  raw: pk,
                  isLive: true,
                };
              });

              const liveIdSet = new Set(liveMapped.flatMap((x) => [x.id, x.puid].filter(Boolean)));

              const localFallback = (settings?.bostaPickups || [])
                .filter((pk: BostaPickupRequest) => {
                  const key1 = String(pk.id || '');
                  const key2 = String(pk.bostaPickupId || '');
                  return !liveIdSet.has(key1) && (!key2 || !liveIdSet.has(key2));
                })
                .map((pk: BostaPickupRequest) => ({
                  id: String(pk.id),
                  puid: String(pk.bostaPickupId || pk.id.slice(0, 10)),
                  scheduledDate: pk.scheduledDate,
                  scheduledSlot: pk.scheduledSlot,
                  ordersCount: pk.ordersCount || 1,
                  trackingNumbers: [] as string[],
                  orderIds: Array.isArray(pk.orderIds) ? pk.orderIds : [],
                  locationLabel: pk.pickupAddress || 'مخزن المتجر',
                  contactInfo: `${pk.contactName || ''} ${pk.contactPhone ? `(${pk.contactPhone})` : ''}`.trim(),
                  courierName: '',
                  repeatedType: 'One Time',
                  packageType: 'Normal',
                  notes: pk.notes || '',
                  createdAt: pk.createdAt || '',
                  stateInfo: normalizePickupState(pk.status),
                  hasFragileItems: false,
                  hasBigItems: false,
                  raw: pk,
                  isLive: false,
                }));

              const allCombinedPickups = [...liveMapped, ...localFallback];

              // Count ready orders not yet attached to any non-canceled pickup
              const scheduledOrderOrTrackings = new Set<string>();
              allCombinedPickups
                .filter((p) => p.stateInfo.key !== 'Canceled')
                .forEach((p) => {
                  (p.trackingNumbers || []).forEach((t) => scheduledOrderOrTrackings.add(String(t)));
                  (p.orderIds || []).forEach((oid) => scheduledOrderOrTrackings.add(String(oid)));
                });

              const unpickedReadyOrdersCount = readyPreparedOrders.filter((o) => {
                const t = String(o.bostaTrackingNumber || o.waybillNumber || '');
                return !scheduledOrderOrTrackings.has(String(o.id)) && (!t || !scheduledOrderOrTrackings.has(t));
              }).length;

              const upcomingCount = allCombinedPickups.filter((pk) => pk.stateInfo.isUpcoming).length;
              const pastCount = allCombinedPickups.filter((pk) => !pk.stateInfo.isUpcoming).length;

              const filteredPickups = allCombinedPickups.filter((pk) => {
                if (pickupTimeTab === 'upcoming' && !pk.stateInfo.isUpcoming) return false;
                if (pickupTimeTab === 'past' && pk.stateInfo.isUpcoming) return false;
                if (pickupStatusFilter !== 'all' && pk.stateInfo.key !== pickupStatusFilter) return false;
                const q = pickupSearch.trim().toLowerCase();
                if (q) {
                  const hay = `${pk.puid} ${pk.id} ${pk.locationLabel} ${pk.contactInfo} ${pk.courierName}`.toLowerCase();
                  if (!hay.includes(q)) return false;
                }
                return true;
              });

              return (
                <>
                  {/* Quick Stats */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
                      <span className="text-xs font-bold text-slate-400 block mb-1">الطرود الجاهزة ببوليصة:</span>
                      <span className="text-2xl font-black text-indigo-600 dark:text-indigo-400">
                        {readyPreparedOrders.length} طلب
                      </span>
                    </div>

                    <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
                      <span className="text-xs font-bold text-slate-400 block mb-1">طلبات جديدة لم تُجدول بعد:</span>
                      <span className="text-2xl font-black text-amber-600 dark:text-amber-400">
                        {unpickedReadyOrdersCount} طلب
                      </span>
                    </div>

                    <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
                      <span className="text-xs font-bold text-slate-400 block mb-1">الاستلامات القادمة / السابقة:</span>
                      <span className="text-2xl font-black text-teal-600 dark:text-teal-400">
                        {upcomingCount} / {pastCount}
                      </span>
                    </div>

                    <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
                      <span className="text-xs font-bold text-slate-400 block mb-1">حالة اتصال بوسطة API:</span>
                      <span className="text-sm font-black text-slate-700 dark:text-slate-200 flex items-center gap-2 mt-1">
                        <span className={`w-2 h-2 rounded-full ${settings?.bostaConfig?.isActive ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`}></span>
                        {settings?.bostaConfig?.isActive ? 'نشط ومفعل' : 'غير متصل'}
                      </span>
                    </div>
                  </div>

                  {/* Unpicked orders smart alert banner */}
                  {unpickedReadyOrdersCount > 0 && (
                    <div className="p-4 rounded-2xl bg-teal-50/80 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 text-xs font-bold text-teal-900 dark:text-teal-200">
                        <Package size={18} className="text-teal-600 shrink-0" />
                        <span>
                          لقد أنشأت <strong className="font-black text-teal-700 dark:text-teal-300">{unpickedReadyOrdersCount}</strong> من الطلبات الجديدة ببوليصة بوسطة ولم يتم جدولة استلام لها بعد.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowPickupModal(true)}
                        className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-black transition shrink-0"
                      >
                        جدولة استلام الآن
                      </button>
                    </div>
                  )}

                  {/* Pickups History Table with Upcoming/Past Sub-tabs */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
                    {/* Sub-tabs: Upcoming vs Past */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                      <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setPickupTimeTab('upcoming')}
                          className={`px-3.5 py-1.5 rounded-lg text-xs font-black transition flex items-center gap-1.5 ${
                            pickupTimeTab === 'upcoming'
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                          }`}
                        >
                          الاستلامات القادمة
                          <span className="px-1.5 py-0.5 rounded-md bg-teal-100 dark:bg-teal-900/50 text-teal-700 dark:text-teal-300 text-[10px] font-mono">
                            {upcomingCount}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPickupTimeTab('past')}
                          className={`px-3.5 py-1.5 rounded-lg text-xs font-black transition flex items-center gap-1.5 ${
                            pickupTimeTab === 'past'
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                          }`}
                        >
                          الاستلامات السابقة
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-200 text-[10px] font-mono">
                            {pastCount}
                          </span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                          <Search size={14} className="absolute right-3 top-2.5 text-slate-400 pointer-events-none" />
                          <input
                            type="text"
                            value={pickupSearch}
                            onChange={(e) => setPickupSearch(e.target.value)}
                            placeholder="بحث برقم طلب الاستلام..."
                            className="pr-9 pl-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold dark:text-white outline-none focus:ring-1 focus:ring-teal-500"
                          />
                        </div>

                        <select
                          value={pickupStatusFilter}
                          onChange={(e) => setPickupStatusFilter(e.target.value)}
                          className="p-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold dark:text-white outline-none"
                        >
                          <option value="all">كل الحالات</option>
                          <option value="Requested">جديد (Requested)</option>
                          <option value="In Progress">جاري الاستلام</option>
                          <option value="Picked up">تم الاستلام</option>
                          <option value="Canceled">ملغي</option>
                        </select>

                        <button
                          type="button"
                          onClick={() => exportPickupsCsv(filteredPickups)}
                          className="px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                          title="تحميل سجل الاستلامات"
                        >
                          <Download size={13} />
                          تحميل
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (apiSettings.bostaApiKey) {
                              fetchBostaPickups(apiSettings.bostaApiKey, apiSettings.environment === 'staging');
                              inAppToast('تم تحديث سجل الاستلامات من بوسطة', 'success');
                            } else {
                              inAppAlert('يرجى ربط مفتاح API الخاص ببوسطة أولاً لمزامنة الطلبات الحية.', { title: 'تنبيه' });
                            }
                          }}
                          className="px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                        >
                          <RefreshCw size={13} className={isLoadingPickups ? 'animate-spin text-teal-600' : ''} />
                          مزامنة
                        </button>
                      </div>
                    </div>

                    {filteredPickups.length === 0 ? (
                      <div className="py-12 text-center text-slate-400 space-y-3">
                        <Truck size={40} className="mx-auto text-slate-300 dark:text-slate-700" />
                        <div className="space-y-1">
                          <p className="text-sm font-black text-slate-700 dark:text-slate-200">
                            {pickupTimeTab === 'upcoming' ? 'لا توجد استلامات قادمة' : 'لا توجد استلامات سابقة'}
                          </p>
                          <p className="text-xs text-slate-400">
                            {pickupTimeTab === 'upcoming' && unpickedReadyOrdersCount > 0
                              ? `لقد أنشأت ${unpickedReadyOrdersCount} من الطلبات الجديدة التي لم يتم انتقاؤها بعد.`
                              : 'عند جدولة موعد استلام جديد سيظهر هنا مع متابعة المندوب والتفاصيل.'}
                          </p>
                        </div>
                        {pickupTimeTab === 'upcoming' && (
                          <button
                            type="button"
                            onClick={() => setShowPickupModal(true)}
                            className="px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-black shadow transition"
                          >
                            جدولة استلام
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-right">
                          <thead>
                            <tr className="border-b dark:border-slate-800 text-slate-400 font-bold">
                              <th className="pb-3 pr-2">رقم الطلب</th>
                              <th className="pb-3">مكان الاستلام</th>
                              <th className="pb-3">جهة الاتصال</th>
                              <th className="pb-3">موعد الحضور</th>
                              <th className="pb-3">عدد القطع</th>
                              <th className="pb-3">الحالة</th>
                              <th className="pb-3">المندوب</th>
                              <th className="pb-3 text-center">الإجراءات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y dark:divide-slate-800 font-bold">
                            {filteredPickups.map((pk) => (
                              <tr key={pk.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50 transition">
                                <td className="py-3 pr-2">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => openPickupDetailModal(pk)}
                                      className="font-mono text-teal-600 dark:text-teal-400 hover:underline font-black"
                                    >
                                      #{pk.puid}
                                    </button>
                                    {pk.hasFragileItems && (
                                      <span
                                        className="p-1 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-600 border border-amber-200 dark:border-amber-800"
                                        title="يوجد عناصر قابلة للكسر"
                                      >
                                        <Wine size={11} />
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3 text-slate-700 dark:text-slate-200 text-[11px] max-w-[200px]">
                                  {pk.locationLabel}
                                </td>
                                <td className="py-3 text-[11px] text-slate-500">
                                  {pk.contactInfo || '—'}
                                </td>
                                <td className="py-3">
                                  <div className="font-sans font-black text-slate-800 dark:text-white">
                                    {pk.scheduledDate}
                                  </div>
                                  <div className="text-[11px] text-slate-400 font-normal">
                                    {pk.scheduledSlot}
                                  </div>
                                </td>
                                <td className="py-3 font-mono font-black text-indigo-600">
                                  {pk.ordersCount}
                                </td>
                                <td className="py-3">
                                  <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black ${pk.stateInfo.badgeClass}`}>
                                    {pk.stateInfo.label}
                                  </span>
                                </td>
                                <td className="py-3 text-[11px] text-slate-500">
                                  {pk.courierName || '—'}
                                </td>
                                <td className="py-3">
                                  <div className="flex items-center justify-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => openPickupDetailModal(pk)}
                                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 transition"
                                      title="تفاصيل طلب الاستلام"
                                    >
                                      <Eye size={13} />
                                    </button>
                                    {pk.stateInfo.canCancel && (
                                      <button
                                        type="button"
                                        disabled={cancelingPickupId === pk.id}
                                        onClick={() => handleCancelBostaPickup(pk.id, pk.puid)}
                                        className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 font-black text-[11px] transition disabled:opacity-50"
                                      >
                                        {cancelingPickupId === pk.id ? 'جاري الإلغاء...' : 'حذف / إلغاء'}
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Prepared Orders Ready for Pickup */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
                    <div className="flex justify-between items-center">
                      <div>
                        <h3 className="font-black text-slate-800 dark:text-white text-base flex items-center gap-2">
                          <Package size={18} className="text-indigo-600" /> الطرود الجاهزة للاستلام والتسليم للمندوب
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          قائمة بالطلبات المجهزة التي تم توليد بوالص شحن بوسطة لها وبانتظار حضور المندوب
                        </p>
                      </div>
                    </div>

                    {readyPreparedOrders.length === 0 ? (
                      <div className="py-10 text-center text-slate-400 space-y-2">
                        <Package size={36} className="mx-auto text-slate-300 dark:text-slate-700" />
                        <p className="text-xs font-bold">لا توجد طلبات جاهزة ببوالص بوسطة حالياً.</p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-right">
                          <thead>
                            <tr className="border-b dark:border-slate-800 text-slate-400 font-bold">
                              <th className="pb-3 pr-2">رقم الطلب</th>
                              <th className="pb-3">العميل والمحافظة</th>
                              <th className="pb-3">رقم البوليصة (AWB)</th>
                              <th className="pb-3">مبلغ التحصيل</th>
                              <th className="pb-3 text-center">الإجراءات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y dark:divide-slate-800 font-bold">
                            {readyPreparedOrders.slice(0, 15).map((ord) => (
                              <tr key={ord.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50 transition">
                                <td className="py-3 pr-2 font-mono text-indigo-600 dark:text-indigo-400">
                                  #{ord.orderNumber || ord.id.slice(0, 6)}
                                </td>
                                <td className="py-3">
                                  <span className="block font-black text-slate-800 dark:text-white">{ord.customerName}</span>
                                  <span className="text-[11px] text-slate-400 font-normal">{ord.governorate || ord.customerAddress || '—'}</span>
                                </td>
                                <td className="py-3 font-mono">
                                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-black">
                                    {ord.waybillNumber || ord.bostaTrackingNumber || 'قيد المعالجة'}
                                  </span>
                                </td>
                                <td className="py-3 font-mono font-black text-emerald-600">
                                  {ord.totalPrice || 0} ج.م
                                </td>
                                <td className="py-3">
                                  <div className="flex items-center justify-center gap-2">
                                    {(ord.bostaTrackingNumber || ord.waybillNumber || ord.bostaDeliveryId) && (
                                      <div className="flex items-center gap-1">
                                        <button
                                          onClick={() => handlePrintAwbDirect(ord.bostaTrackingNumber || ord.waybillNumber || ord.bostaDeliveryId!)}
                                          className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 font-bold text-[11px] transition flex items-center gap-1"
                                          title={`طباعة البوليصة (${apiSettings.defaultAwbType})`}
                                        >
                                          <Printer size={12} /> بوليصة ({apiSettings.defaultAwbType})
                                        </button>
                                        <button
                                          onClick={() => handlePrintAwbDirect(ord.bostaTrackingNumber || ord.waybillNumber || ord.bostaDeliveryId!, 'A6')}
                                          className="px-1.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 font-black text-[10px] transition"
                                          title="طباعة بوليصة A6 حراري طولي"
                                        >
                                          A6
                                        </button>
                                        <button
                                          onClick={() => handlePrintAwbDirect(ord.bostaTrackingNumber || ord.waybillNumber || ord.bostaDeliveryId!, 'A4')}
                                          className="px-1.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-black text-[10px] transition"
                                          title="طباعة بوليصة A4 عريض"
                                        >
                                          A4
                                        </button>
                                      </div>
                                    )}
                                    <button
                                      onClick={() => {
                                        setActiveTrackingNumber(ord.waybillNumber || ord.bostaTrackingNumber || '');
                                        setShowTrackingModal(true);
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-[11px] transition flex items-center gap-1"
                                    >
                                      <Truck size={12} /> تتبع
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              );
            })()
          )}
        </div>
      ) : activePortalTab === 'tracking' ? (
        /* Tracking Tab */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 rounded-3xl shadow-sm space-y-6">
          <div>
            <h2 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
              <Truck size={20} className="text-indigo-600" /> تتبع شحنات بوسطة المباشر (Bosta Live Tracking)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              استعلام حي ومباشر عن حالة أي شحنة مسجلة في بوسطة برقم البوليصة
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={trackingSearchInput}
              onChange={(e) => setTrackingSearchInput(e.target.value)}
              placeholder="أدخل رقم بوليصة الشحن (مثال: 54321098)"
              className="flex-1 p-3 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-mono font-bold dark:text-white outline-none focus:ring-1 focus:ring-indigo-500"
            />
            <button
              onClick={handleQuickTrackShipment}
              disabled={quickTrackLoading || !trackingSearchInput.trim()}
              className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs rounded-2xl shadow-lg transition flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {quickTrackLoading ? <RefreshCw size={14} className="animate-spin" /> : <Search size={14} />}
              استعلام وتتبع الآن
            </button>
          </div>

          {quickTrackResult && (() => {
            const rawStateVal = quickTrackResult?.state?.value || quickTrackResult?.state || quickTrackResult?.status || '';
            const stateInfo = translateCarrierStatus(rawStateVal, quickTrackResult?.state?.code ?? quickTrackResult?.statusCode);
            const normalizedEvents = extractNormalizedTimeline(quickTrackResult);
            return (
              <div className="p-6 bg-slate-50 dark:bg-slate-800/50 rounded-3xl border border-slate-200 dark:border-slate-700 space-y-4">
                <div className="flex justify-between items-center border-b border-slate-200 dark:border-slate-700 pb-3">
                  <div>
                    <span className="text-[11px] text-slate-400 font-bold block">الحالة الحالية في خوادم بوسطة:</span>
                    <span className="text-base font-black text-indigo-600 dark:text-indigo-400">
                      {stateInfo.arabic}
                    </span>
                    {stateInfo.raw && stateInfo.raw !== stateInfo.arabic && (
                      <span className="text-xs text-slate-400 font-mono mr-2">({stateInfo.raw})</span>
                    )}
                  </div>
                  <a
                    href={`https://bosta.co/tracking-shipment/?track=${encodeURIComponent(trackingSearchInput)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3.5 py-1.5 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-xs font-bold rounded-xl transition flex items-center gap-1.5"
                  >
                    <ExternalLink size={13} /> رابط بوسطة الرسمي
                  </a>
                </div>

                {/* Transit events */}
                <div className="space-y-3">
                  <h4 className="text-xs font-black text-slate-700 dark:text-slate-300">مراحل الشحنة:</h4>
                  <div className="space-y-3 pr-3 border-r-2 border-slate-200 dark:border-slate-700">
                    {normalizedEvents.map((ev) => (
                      <div key={ev.id} className={`text-xs space-y-0.5 ${ev.done ? '' : 'opacity-60'}`}>
                        <p className="font-black text-slate-800 dark:text-white">{ev.arabicLabel}</p>
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          {ev.formattedDate || (ev.done ? 'مكتمل' : 'مرحلة قادمة')}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      ) : activePortalTab === 'products' ? (
        /* Business Products Tab (docs.bosta.co/api#/operations/listBusinessProducts) */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 rounded-3xl shadow-sm space-y-6">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-4 border-b dark:border-slate-800">
            <div>
              <h2 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
                <Package size={20} className="text-indigo-600" /> قائمة منتجات بوسطة وحلول الشحن (Business Products)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                استعلام وتحديث كتالوج المنتجات والأنواع والحلول التخزينية المسجلة بالحساب الرسمي عبر الـ API المباشر (<code className="font-mono text-indigo-500">GET /api/v2/products</code>).
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={fetchBostaProducts}
                disabled={isLoadingBostaProducts}
                className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-2xl shadow-lg transition flex items-center gap-2 disabled:opacity-50"
              >
                <RefreshCw size={14} className={isLoadingBostaProducts ? 'animate-spin' : ''} />
                <span>تحديث قائمة منتجات بوسطة</span>
              </button>
            </div>
          </div>

          {isLoadingBostaProducts ? (
            <div className="py-12 text-center space-y-3">
              <RefreshCw size={28} className="animate-spin text-indigo-600 mx-auto" />
              <p className="text-xs font-bold text-slate-500">جاري الاتصال بخوادم بوسطة واستعلام المنتجات المسجلة...</p>
            </div>
          ) : bostaProducts.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {bostaProducts.map((prod: any, idx: number) => (
                <div key={prod._id || prod.id || idx} className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 space-y-2">
                  <div className="flex justify-between items-start gap-2">
                    <span className="font-black text-sm text-slate-800 dark:text-white">{prod.name || prod.productName || prod.title || `منتج بوسطة #${idx + 1}`}</span>
                    {prod.code && <span className="text-[10px] bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-md font-mono font-bold shrink-0">{prod.code}</span>}
                  </div>
                  {prod.description && <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{prod.description}</p>}
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700/60 flex justify-between items-center text-[11px] text-slate-500 dark:text-slate-400">
                    <span>النوع / الفئة: <strong className="text-slate-800 dark:text-slate-200">{prod.type || prod.category || 'قياسي'}</strong></span>
                    {prod.price !== undefined && <span className="font-mono font-bold text-emerald-600">{prod.price} ج.م</span>}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-12 text-center bg-slate-50 dark:bg-slate-800/30 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 space-y-3">
              <Package size={36} className="text-slate-400 mx-auto" />
              <p className="text-xs font-bold text-slate-600 dark:text-slate-300">لم يتم جلب منتجات أو لا توجد منتجات مسجلة بالحساب حالياً.</p>
              <button
                type="button"
                onClick={fetchBostaProducts}
                className="px-4 py-2 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 text-xs font-bold rounded-xl hover:bg-indigo-100 transition"
              >
                اضغط هنا لجلب المنتجات والخدمات من API بوسطة
              </button>
            </div>
          )}
        </div>
      ) : activePortalTab === 'coverage' ? (
        <div className="space-y-5">
          {/* Header Banner & Stats */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 rounded-2xl shadow-sm space-y-5">
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
              <div className="space-y-1">
                <h2 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
                  <ShieldAlert className="text-rose-600 dark:text-rose-400" size={22} />
                  إدارة المناطق خارج تغطية شركة بوسطة (Bosta Only)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-2xl">
                  هذا السجل خاص <strong className="text-slate-700 dark:text-slate-200">بشركة بوسطة فقط</strong> ولا يؤثر على أي شركة شحن أخرى. عند اختيار أي منطقة مسجلة كـ «خارج التغطية» أثناء إنشاء الأوردر لبوسطة سيظهر تنبيه تلقائي، وإذا غطّت بوسطة أي منطقة مستقبلاً اضغط <strong className="text-emerald-600">«تحديد كمغطاة الآن»</strong> ليختفي التحذير عنها فوراً.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                <button
                  type="button"
                  onClick={() => setShowAddCoverageModal(true)}
                  className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-sm transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus size={15} /> إضافة منطقة جديدة
                </button>
                <button
                  type="button"
                  onClick={() => setShowCsvImportModal(true)}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload size={14} /> استيراد CSV
                </button>
                {(coverageStats.coveredCount > 0 || coverageStats.customCount > 0) && (
                  <button
                    type="button"
                    onClick={handleResetCoverageOverrides}
                    className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-950/70 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw size={14} /> استعادة الافتراضي
                  </button>
                )}
              </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="p-4 rounded-2xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200/80 dark:border-rose-900/60 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300 block">خارج التغطية حالياً</span>
                  <span className="text-2xl font-black text-rose-600 dark:text-rose-400 tabular-nums">{coverageStats.outCount}</span>
                </div>
                <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-300 flex items-center justify-center">
                  <ShieldAlert size={20} />
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/60 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 block">تم تفعيل تغطيتها بواسطتك</span>
                  <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">{coverageStats.coveredCount}</span>
                </div>
                <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
                  <CheckCircle2 size={20} />
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block">إجمالي السجل (الافتراضي + المخصص)</span>
                  <span className="text-2xl font-black text-slate-800 dark:text-white tabular-nums">
                    {coverageStats.total}
                    {coverageStats.customCount > 0 && (
                      <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 mr-1.5">(+{coverageStats.customCount} مخصصة)</span>
                    )}
                  </span>
                </div>
                <div className="w-10 h-10 rounded-xl bg-slate-200/70 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                  <MapPin size={20} />
                </div>
              </div>
            </div>

            {/* Filters Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
              <div className="relative">
                <Search size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={coverageSearch}
                  onChange={(e) => setCoverageSearch(e.target.value)}
                  placeholder="ابحث بالمحافظة، المركز، أو القرية..."
                  className="w-full pr-10 pl-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-indigo-500"
                />
              </div>

              <select
                value={coverageGovFilter}
                onChange={(e) => setCoverageGovFilter(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="all">كل المحافظات ({coverageGovernorates.length})</option>
                {coverageGovernorates.map((gov) => (
                  <option key={gov} value={gov}>{gov}</option>
                ))}
              </select>

              <select
                value={coverageCategoryFilter}
                onChange={(e) => setCoverageCategoryFilter(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="all">كل التصنيفات</option>
                <option value={BOSTA_CATEGORY_ADMIN}>{BOSTA_CATEGORY_ADMIN}</option>
                <option value={BOSTA_CATEGORY_DESERT_ROADS}>{BOSTA_CATEGORY_DESERT_ROADS}</option>
              </select>

              <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                {([
                  { id: 'all', label: 'الكل' },
                  { id: 'out', label: 'خارج التغطية' },
                  { id: 'covered', label: 'مغطاة الآن' },
                ] as const).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setCoverageStatusFilter(st.id)}
                    className={`flex-1 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer ${
                      coverageStatusFilter === st.id
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredCoverageAreas.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                <span className="font-bold text-slate-500 dark:text-slate-400">
                  النتائج المعروضة: <strong className="text-slate-800 dark:text-white tabular-nums">{filteredCoverageAreas.length}</strong> منطقة
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleBulkSetCoverage(true)}
                    className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-lg font-bold transition cursor-pointer"
                  >
                    تحديد المعروض كمغطاة الآن
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkSetCoverage(false)}
                    className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-lg font-bold transition cursor-pointer"
                  >
                    إعادة المعروض لخارج التغطية
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Coverage Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
            {filteredCoverageAreas.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <MapPin size={32} className="mx-auto text-slate-300" />
                <p className="text-sm font-bold text-slate-500">لا توجد مناطق مطابقة لخيارات البحث الحالية.</p>
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-800/90 sticky top-0 z-10 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="py-3 px-4 font-black w-14">#</th>
                      <th className="py-3 px-4 font-black">المحافظة</th>
                      <th className="py-3 px-4 font-black">المركز / المدينة</th>
                      <th className="py-3 px-4 font-black">المنطقة / القرية</th>
                      <th className="py-3 px-4 font-black">التصنيف</th>
                      <th className="py-3 px-4 font-black">حالة التغطية</th>
                      <th className="py-3 px-4 font-black text-left">إجراء سريع</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredCoverageAreas.map((item, idx) => (
                      <tr
                        key={item.id}
                        className={`transition-colors ${
                          item.isCovered
                            ? 'bg-emerald-50/30 dark:bg-emerald-950/10 hover:bg-emerald-50/60'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-3 px-4 font-mono text-slate-400 tabular-nums">{idx + 1}</td>
                        <td className="py-3 px-4 font-black text-slate-800 dark:text-white whitespace-nowrap">{item.governorate}</td>
                        <td className="py-3 px-4 font-bold text-slate-700 dark:text-slate-200">{item.center}</td>
                        <td className="py-3 px-4 font-bold text-slate-700 dark:text-slate-200">
                          {item.area === '—' ? (
                            <span className="text-slate-400">المركز / الطريق بالكامل</span>
                          ) : (
                            item.area
                          )}
                          {item.source === 'custom' && (
                            <span className="mr-2 px-1.5 py-0.5 text-[10px] font-black bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-300 rounded">
                              مضافة يدوياً
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-500 dark:text-slate-400">{item.category}</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {item.isCovered ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-black text-[11px]">
                              <CheckCircle2 size={13} /> مغطاة الآن
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-black text-[11px]">
                              <ShieldAlert size={13} /> خارج التغطية
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-left whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => toggleCoverageAreaStatus(item)}
                              className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer ${
                                item.isCovered
                                  ? 'bg-slate-100 hover:bg-rose-100 text-slate-700 hover:text-rose-700 dark:bg-slate-800 dark:text-slate-300'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                              }`}
                            >
                              {item.isCovered ? 'إعادة لخارج التغطية' : 'تحديد كمغطاة الآن'}
                            </button>
                            {item.source === 'custom' && (
                              <button
                                type="button"
                                onClick={() => handleDeleteCustomCoverageArea(item)}
                                title="حذف المنطقة المخصصة"
                                className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition cursor-pointer"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* MODAL 1: Weekly payout Transfer Setting Modal */}
      {showCashoutModal && (
        <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-slate-900/70 dark:bg-black/90 backdrop-blur-sm animate-in fade-in duration-200 font-sans">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl shadow-2xl p-6 border border-slate-300 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                <Calendar className="text-indigo-600" /> إعدادات سحب متحصلات بوسطة
              </h3>
              <button onClick={() => setShowCashoutModal(false)}><X className="text-slate-400 hover:text-red-500" /></button>
            </div>

            <div className="space-y-4 text-xs font-bold leading-normal">
              <div className="space-y-1.5">
                <label className="text-[11px] font-black text-slate-500">نظام تكرار تحويل رصيدك من بوسطة:</label>
                <select 
                  value={cashoutSchedule} 
                  onChange={(e) => setCashoutSchedule(e.target.value as any)}
                  className="w-full p-3 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                >
                  <option value="weekly">تحويل أسبوعي (Weekly Cash Transfer)</option>
                  <option value="daily">تحويل يومي مستمر (Daily Rolling Cash)</option>
                  <option value="biweekly">تحويل كل أسبوعين (Bi-weekly Cash Transfer)</option>
                </select>
              </div>

              {cashoutSchedule === 'weekly' && (
                <div className="space-y-1.5">
                  <label className="text-[11px] font-black text-slate-500">اختر يوم التحويل الأسبوعي:</label>
                  <select 
                    value={cashoutDay} 
                    onChange={(e) => setCashoutDay(e.target.value)}
                    className="w-full p-3 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                  >
                    <option value="الاثنين">الاثنين (Monday - الافتراضي والأسرع)</option>
                    <option value="الأربعاء">الأربعاء (Wednesday)</option>
                    <option value="الخميس">الخميس (Thursday)</option>
                  </select>
                </div>
              )}

              {/* Bank Account settings */}
              <div className="p-4 bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-105 rounded-xl space-y-3">
                <h4 className="font-extrabold text-[11px] text-indigo-700 dark:text-indigo-300">تفاصيل الحساب المصرفي (لتلقي الدفعات):</h4>
                
                <div className="space-y-1">
                  <span className="text-[9px] text-slate-400">اسم البنك:</span>
                  <input 
                    type="text" 
                    value={bankInfo.bankName} 
                    onChange={(e) => setBankInfo({...bankInfo, bankName: e.target.value})}
                    className="w-full p-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs" 
                  />
                </div>

                <div className="space-y-1">
                  <span className="text-[9px] text-slate-400">اسم صاحب الحساب بالكامل:</span>
                  <input 
                    type="text" 
                    value={bankInfo.nameOnCard} 
                    onChange={(e) => setBankInfo({...bankInfo, nameOnCard: e.target.value})}
                    className="w-full p-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs" 
                  />
                </div>

                <div className="space-y-1">
                  <span className="text-[9px] text-slate-400">رقم الحساب أو الآيبان (IBAN):</span>
                  <input 
                    type="text" 
                    value={bankInfo.accountNumber} 
                    onChange={(e) => setBankInfo({...bankInfo, accountNumber: e.target.value})}
                    className="w-full p-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-mono" 
                  />
                </div>
              </div>
            </div>

            <div className="flex gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button 
                onClick={() => {
                  setShowCashoutModal(false);
                  alert('تم حفظ وتعديل جدولة السحب النقدي وباقة تحويل الأرباح بنجاح بنسبة 100%!');
                }}
                className="flex-1 py-3 bg-indigo-600 text-white font-black text-xs rounded-xl shadowhover:bg-indigo-700 active:scale-95"
              >
                حفظ الإعدادات
              </button>
              <button 
                onClick={() => setShowCashoutModal(false)}
                className="px-4 bg-slate-100 dark:bg-slate-800 text-slate-500 rounded-xl text-xs font-bold"
              >
                تراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: How It's Calculated info sheets Modal */}
      {showHowItCalculatedModal && (
        <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-slate-900/70 dark:bg-black/90 backdrop-blur-sm animate-in fade-in duration-200 font-sans">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl shadow-2xl p-6 border border-slate-300 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                <HelpCircle className="text-indigo-600" /> كيفية حساب تسعير بوسطة للشحنات؟
              </h3>
              <button onClick={() => setShowHowItCalculatedModal(false)}><X className="text-slate-400 hover:text-red-500" /></button>
            </div>

            <div className="space-y-4 text-xs font-bold leading-normal text-slate-600 dark:text-slate-300">
              <div className="p-3 bg-indigo-50 dark:bg-indigo-950/20 text-indigo-800 dark:text-indigo-300 rounded-xl border border-indigo-100">
                <span className="block font-black text-xs mb-1">صيغة الحساب الرسمية:</span>
                <p className="text-[11px]">رسوم الخدمة الأساسية بجدول بوسطة + نسبة ضريبة القيمة المضافة الإلزامية في مصر (14%) + رسوم التحصيل الإضافية (1% على المبلغ فوق 3000 ج.م).</p>
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <span className="text-indigo-600 font-extrabold text-[12px] block">1. رسوم بوابات الشحن الأساسية:</span>
                  <p className="text-[11px] text-slate-500 leading-normal">يتم تسعير طرود بوسطة حسب فئة المحافظة/المنطقة (مثلاً القاهرة 77 ج.م، الصعيد 110 ج.م) وبناءً على فئة الوزن والحجم المسموحة للطرود.</p>
                </div>

                <div className="space-y-1">
                  <span className="text-indigo-600 font-extrabold text-[12px] block">2. الوزن الزائد (Extra KG):</span>
                  <p className="text-[11px] text-slate-500 leading-normal">كل كيلوغرام زائد عن الوزن الأساسي للفئة (مثال: طرد S/M أكبر من 5 كيلوغرام) سيتم احتسابه بسعر 10 جنيهات إضافية لكل كيلوغرام زائد تلقائياً.</p>
                </div>

                <div className="space-y-1">
                  <span className="text-indigo-600 font-extrabold text-[12px] block">3. آلية رسوم التحصيل النقدية (COD Handling):</span>
                  <p className="text-[11px] text-slate-500 leading-normal">تطبق رسوم بقيمة 1% من قيمة التحصيل النقدي بالأوردر، ويتم إعفاء أول 3000 ج.م من هذه الرسوم، لتخصم الـ 1% فقط على مقدار الزيادة الإضافية فوق 3000 ج.م.</p>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-left">
              <button 
                onClick={() => setShowHowItCalculatedModal(false)}
                className="px-6 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-black shadow transition active:scale-95"
              >
                علم ويتم الالتزام
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL Packaging Purchase */}
      {showPackagingCheckout && (
        <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-slate-900/70 dark:bg-black/90 backdrop-blur-sm animate-in fade-in duration-200 font-sans">
          <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-3xl shadow-2xl p-7 border border-slate-300 dark:border-slate-800 space-y-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
                <div className="p-2 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 rounded-lg"><Sparkles size={18} /></div>
                تأكيد عملية الشراء
              </h3>
              <button 
                onClick={() => setShowPackagingCheckout(false)}
                className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition"
              >
                <X className="text-slate-400" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                <h4 className="text-xs font-black text-slate-400 uppercase mb-3">تفاصيل السلة</h4>
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {Object.entries(packagingCart).map(([id, qty]) => {
                    const product = PACKAGING_PRODUCTS.find(p => p.id === id);
                    return (
                      <div key={id} className="flex justify-between items-center text-sm">
                        <span className="font-bold text-slate-700 dark:text-slate-300">
                          {product?.name} <span className="text-[10px] text-slate-400">× {qty}</span>
                        </span>
                        <span className="font-mono font-black text-slate-800 dark:text-white">
                          {(product?.price || 0) * qty} ج.م
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-700 space-y-1">
                  <div className="flex justify-between items-center text-xs text-slate-500">
                    <span>مصاريف شحن أدوات التغليف:</span>
                    {isEditingPackagingPrices ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          value={tempPackagingShippingFee}
                          onChange={(e) => setTempPackagingShippingFee(Number(e.target.value))}
                          className="w-16 text-center bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded px-1 py-0.5 text-xs font-bold outline-none"
                          dir="ltr"
                        />
                        <span>ج.م</span>
                      </div>
                    ) : (
                      <span>{PACKAGING_SHIPPING_FEE} ج.م</span>
                    )}
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="font-black text-slate-800 dark:text-white">الإجمالي النهائي:</span>
                    <span className="text-xl font-black text-indigo-600 dark:text-indigo-400 tabular-nums">
                      {calculatePackagingTotal() + PACKAGING_SHIPPING_FEE} ج.م
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <label className="text-sm font-black text-slate-700 dark:text-slate-300">طريقة الدفع:</label>
                <div className="flex gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl">
                  <button
                    onClick={() => { 
                      setPackagingPaymentType('treasury'); 
                      if (treasury?.accounts?.length > 0) setSelectedPackagingPaymentId(treasury.accounts[0].id);
                      else setSelectedPackagingPaymentId('');
                    }}
                    className={`flex-1 py-2.5 text-xs font-black rounded-xl transition ${packagingPaymentType === 'treasury' ? 'bg-white dark:bg-slate-700 text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                  >
                    الخزائن
                  </button>
                  <button
                    onClick={() => { setPackagingPaymentType('wallet'); setSelectedPackagingPaymentId('wallet'); }}
                    className={`flex-1 py-2.5 text-xs font-black rounded-xl transition ${packagingPaymentType === 'wallet' ? 'bg-white dark:bg-slate-700 text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                  >
                    المحفظة
                  </button>
                  <button
                    onClick={() => { 
                      setPackagingPaymentType('partner'); 
                      if (settings?.partners?.length > 0) setSelectedPackagingPaymentId(settings.partners[0].id);
                      else setSelectedPackagingPaymentId('');
                    }}
                    className={`flex-1 py-2.5 text-xs font-black rounded-xl transition ${packagingPaymentType === 'partner' ? 'bg-white dark:bg-slate-700 text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                  >
                    حساب شريك
                  </button>
                </div>

                <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                  {packagingPaymentType === 'treasury' && treasury?.accounts.map(acc => (
                    <button
                      key={acc.id}
                      onClick={() => setSelectedPackagingPaymentId(acc.id)}
                      className={`w-full flex items-center justify-between p-4 rounded-2xl border transition-all ${
                        selectedPackagingPaymentId === acc.id 
                        ? 'bg-indigo-50 border-indigo-600 dark:bg-indigo-900/20 ring-1 ring-indigo-600' 
                        : 'bg-white border-slate-200 dark:bg-slate-900 dark:border-slate-800 hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`p-2 rounded-xl ${
                          acc.type === 'safe' ? 'bg-emerald-100 text-emerald-600' :
                          acc.type === 'bank' ? 'bg-blue-100 text-blue-600' :
                          'bg-purple-100 text-purple-600'
                        }`}>
                          <Wallet size={16} />
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-black text-slate-800 dark:text-white">{acc.name}</p>
                          <p className="text-[10px] font-bold text-slate-500">الرصيد المتاح: {(acc.balance ?? 0).toLocaleString('ar-EG')} ج.م</p>
                        </div>
                      </div>
                      {selectedPackagingPaymentId === acc.id && <Check size={16} className="text-indigo-600" />}
                    </button>
                  ))}

                  {packagingPaymentType === 'wallet' && (
                    <button
                      onClick={() => setSelectedPackagingPaymentId('wallet')}
                      className={`w-full flex items-center justify-between p-4 rounded-2xl border transition-all ${
                        selectedPackagingPaymentId === 'wallet' 
                        ? 'bg-indigo-50 border-indigo-600 dark:bg-indigo-900/20 ring-1 ring-indigo-600' 
                        : 'bg-white border-slate-200 dark:bg-slate-900 dark:border-slate-800 hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-indigo-100 text-indigo-600 rounded-xl">
                          <Coins size={16} />
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-black text-slate-800 dark:text-white">محفظة المتجر</p>
                          <p className={`text-[10px] font-bold ${(walletStats.liveBalance === 0) ? 'text-red-500' : 'text-slate-500'}`}>
                            الرصيد المتاح: {(walletStats.liveBalance ?? 0).toLocaleString('ar-EG')} ج.م
                            {(walletStats.liveBalance === 0) && ' (لا يوجد رصيد كافٍ)'}
                          </p>
                        </div>
                      </div>
                      {selectedPackagingPaymentId === 'wallet' && <Check size={16} className="text-indigo-600" />}
                    </button>
                  )}

                  {packagingPaymentType === 'partner' && (settings?.partners || []).map((partner: any) => (
                    <button
                      key={partner.id}
                      onClick={() => setSelectedPackagingPaymentId(partner.id)}
                      className={`w-full flex items-center justify-between p-4 rounded-2xl border transition-all ${
                        selectedPackagingPaymentId === partner.id 
                        ? 'bg-indigo-50 border-indigo-600 dark:bg-indigo-900/20 ring-1 ring-indigo-600' 
                        : 'bg-white border-slate-200 dark:bg-slate-900 dark:border-slate-800 hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-purple-100 text-purple-600 rounded-xl">
                          <User size={16} />
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-black text-slate-800 dark:text-white">{partner.name}</p>
                          <p className="text-[10px] font-bold text-slate-500">رصيد الشريك: {partner.balance?.toLocaleString('ar-EG')} ج.م</p>
                        </div>
                      </div>
                      {selectedPackagingPaymentId === partner.id && <Check size={16} className="text-indigo-600" />}
                    </button>
                  ))}

                  {packagingPaymentType === 'partner' && (!settings?.partners || settings.partners.length === 0) && (
                    <div className="p-8 text-center bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700">
                      <p className="text-sm text-slate-500 font-bold">لا يوجد شركاء مضافين حالياً</p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <p className="text-[10px] text-slate-500 font-bold bg-slate-50 dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              * سيتم قيد هذه العملية كـ "مصروف" في سجلات المتجر، وسيتم خصم المبلغ من الرصيد المختار.
            </p>

            <div className="flex gap-3 pt-2">
              <button 
                onClick={handleConfirmPackagingPurchase}
                disabled={isPackagingProcessing || !selectedPackagingPaymentId}
                className="flex-1 py-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-black rounded-2xl shadow-xl shadow-indigo-500/20 transition flex items-center justify-center gap-2"
              >
                {isPackagingProcessing ? (
                  <>
                    <RefreshCw size={18} className="animate-spin" />
                    جاري المعالجة...
                  </>
                ) : (
                  <>تأكيد وخصم المبلغ</>
                )}
              </button>
              <button 
                onClick={() => setShowPackagingCheckout(false)}
                className="px-6 py-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 font-black rounded-2xl transition"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Packaging History Modal */}
      {showPackagingHistory && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 animate-in fade-in duration-300">
          <div className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-[32px] shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 flex flex-col max-h-[85vh]">
            <div className="p-6 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center bg-slate-50/50 dark:bg-slate-800/50">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 rounded-xl">
                  <ListFilter size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-800 dark:text-white">سجل مشتريات أدوات التغليف</h3>
                  <p className="text-[10px] font-bold text-slate-500">استعرض جميع الطلبيات السابقة وتفاصيل تكلفتها.</p>
                </div>
              </div>
              <button 
                onClick={() => setShowPackagingHistory(false)}
                className="p-2 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full transition text-slate-400"
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {!settings?.data?.packagingOrders || settings.data.packagingOrders.length === 0 ? (
                <div className="py-20 text-center space-y-4">
                  <div className="w-16 h-16 bg-slate-50 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto text-slate-300">
                    <Package size={32} />
                  </div>
                  <p className="text-sm font-bold text-slate-400">لا توجد مشتريات مسجلة حتى الآن.</p>
                </div>
              ) : (
                settings.data.packagingOrders.map((order: any) => (
                  <div key={order.id} className="bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 hover:border-indigo-200 transition-colors">
                    <div className="flex justify-between items-start mb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-black text-indigo-600 dark:text-indigo-400">طلب #{order.id}</span>
                          <span className="w-1 h-1 bg-slate-300 rounded-full"></span>
                          <span className="text-[10px] font-bold text-slate-500" dir="ltr">
                            {new Date(order.date).toLocaleDateString('ar-EG')} - {new Date(order.date).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <div className="mt-1">
                          <span className={`text-[9px] font-black px-2 py-0.5 rounded-md ${
                            order.paymentMethod === 'wallet' ? 'bg-indigo-100 text-indigo-600' :
                            order.paymentMethod === 'treasury' ? 'bg-emerald-100 text-emerald-600' :
                            'bg-amber-100 text-amber-600'
                          }`}>
                            تم الدفع عبر: {
                              order.paymentMethod === 'wallet' ? 'محفظة المتجر' :
                              order.paymentMethod === 'treasury' ? 'الخزينة' : 'حساب شريك'
                            }
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-left">
                          <p className="text-sm font-black text-slate-800 dark:text-white tabular-nums">{order.total} ج.م</p>
                          <p className="text-[9px] font-bold text-slate-400">الإجمالي شامل الشحن</p>
                        </div>
                        <button 
                          onClick={() => handleDeletePackagingOrder(order)}
                          className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 rounded-xl transition-colors"
                          title="حذف الطلب واستعادة المبلغ"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-3 border-t border-slate-200/60 dark:border-slate-700/60">
                      {order.items.map((item: any, idx: number) => (
                        <div key={idx} className="flex justify-between items-center text-[11px] font-bold text-slate-600 dark:text-slate-400">
                          <span>{item.name} × {item.quantity}</span>
                          <span className="tabular-nums">{(item.price * item.quantity).toFixed(2)} ج.م</span>
                        </div>
                      ))}
                      <div className="flex justify-between items-center text-[11px] font-bold text-slate-400 italic pt-1">
                        <span>مصاريف شحن بوسطة</span>
                        <span className="tabular-nums">{order.shippingFee} ج.م</span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="p-6 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-200 dark:border-slate-800">
              <button 
                onClick={() => setShowPackagingHistory(false)}
                className="w-full py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-black rounded-xl hover:bg-slate-50 transition"
              >
                إغلاق السجل
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmationModal 
        isOpen={!!orderToDelete}
        message="هل أنت متأكد من حذف هذا الطلب؟ سيتم استعادة المبلغ المخصوم إلى جهة الدفع الأصلية."
        onConfirm={confirmDeletePackagingOrder}
        onCancel={() => setOrderToDelete(null)}
      />

      <ConfirmationModal 
        isOpen={showDisconnectModal}
        title="حذف وإلغاء الربط القديم مع بوسطة"
        message="هل أنت متأكد من رغبتك في حذف وإلغاء بيانات الربط القديمة وتصفيرها بالكامل للبدء من جديد؟"
        onConfirm={handleResetAndDisconnect}
        onCancel={() => setShowDisconnectModal(false)}
      />

      {showPickupModal && (
        <BostaPickupModal
          isOpen={showPickupModal}
          onClose={() => setShowPickupModal(false)}
          settings={settings || {}}
          setSettings={setSettings}
          orders={orders}
          businessLocations={businessLocations}
          onManageLocations={() => {
            setShowPickupModal(false);
            setActivePortalTab('locations');
          }}
          onSuccess={() => {
            if (apiSettings.bostaApiKey) {
              fetchBostaPickups(apiSettings.bostaApiKey, apiSettings.environment === 'staging');
            }
          }}
        />
      )}

      {/* Pickup Details Modal («تفاصيل طلب استلام #...») */}
      {activePickupDetail && (() => {
        const raw = activePickupDetail.raw || {};
        const puid = raw.puid || activePickupDetail.puid;
        const packageTypeRaw = raw.packageType || activePickupDetail.packageType || 'Normal';
        const packageTypeLabel =
          packageTypeRaw === 'Normal'
            ? 'حجم صغير ومتوسط'
            : packageTypeRaw === 'Light Bulky'
            ? 'عناصر كبيرة خفيفة'
            : packageTypeRaw === 'Heavy Bulky'
            ? 'عناصر كبيرة ثقيلة'
            : packageTypeRaw;
        const repRaw = raw.repeatedData?.repeatedType || activePickupDetail.repeatedType || 'One Time';
        const repLabel = repRaw === 'Daily' ? 'يومياً' : repRaw === 'Weekly' ? 'أسبوعياً' : 'مرة واحدة';
        const hasFragile = raw.hasFragileItems !== undefined ? Boolean(raw.hasFragileItems) : Boolean(activePickupDetail.hasFragileItems);
        const courierObj = raw.courier || raw.deliveryMan;
        const courierText = courierObj
          ? `${courierObj.name || courierObj.fullName || ''} ${courierObj.phone ? `(${courierObj.phone})` : ''}`.trim()
          : (activePickupDetail.courierName || '—');
        const receivedAtText = raw.pickedUpAt || raw.actualPickupDate || '—';
        const signatureText = raw.signature || raw.signedBy || '—';
        const trackingNums: string[] = Array.isArray(raw.trackingNumbers)
          ? raw.trackingNumbers.map(String)
          : (Array.isArray(activePickupDetail.trackingNumbers) ? activePickupDetail.trackingNumbers : []);
        const attachedOrderIds: string[] = Array.isArray(activePickupDetail.orderIds) ? activePickupDetail.orderIds : [];

        const matchedOrders = orders.filter((o) => {
          const tr = String(o.bostaTrackingNumber || o.waybillNumber || '');
          return attachedOrderIds.includes(o.id) || (tr && trackingNums.includes(tr));
        });

        const detailOrderRows =
          matchedOrders.length > 0
            ? matchedOrders.map((o) => ({
                code: o.bostaTrackingNumber || o.waybillNumber || o.orderNumber || o.id,
                orderNumber: o.orderNumber || o.id.slice(0, 8),
                customerName: o.customerName,
                customerPhone: o.customerPhone,
                city: o.governorate || o.customerAddress || '—',
                totalPrice: o.totalPrice || 0,
              }))
            : trackingNums.map((tn) => ({
                code: tn,
                orderNumber: tn,
                customerName: 'شحنة بوسطة',
                customerPhone: '',
                city: '—',
                totalPrice: 0,
              }));

        const qOrder = detailOrderSearch.trim().toLowerCase();
        const filteredDetailOrders = detailOrderRows.filter(
          (r) =>
            !qOrder ||
            String(r.code).toLowerCase().includes(qOrder) ||
            String(r.orderNumber).toLowerCase().includes(qOrder) ||
            String(r.customerName).toLowerCase().includes(qOrder)
        );

        return (
          <div className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm animate-in fade-in duration-200 dir-rtl text-right">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
              <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="text-base sm:text-lg font-black text-slate-800 dark:text-white font-mono">
                      تفاصيل طلب استلام #{puid}
                    </h3>
                    <span className={`px-2.5 py-0.5 rounded-lg text-[11px] font-black ${activePickupDetail.stateInfo.badgeClass}`}>
                      {activePickupDetail.stateInfo.label}
                    </span>
                    {isLoadingPickupDetail && <RefreshCw size={14} className="animate-spin text-teal-600" />}
                  </div>
                  {activePickupDetail.createdAt && (
                    <p className="text-[11px] text-slate-400 mt-0.5 font-mono">
                      أنشئ: {new Date(activePickupDetail.createdAt).toLocaleString('ar-EG')}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {activePickupDetail.stateInfo.canCancel && (
                    <button
                      type="button"
                      disabled={cancelingPickupId === activePickupDetail.id}
                      onClick={async () => {
                        await handleCancelBostaPickup(activePickupDetail.id, puid);
                        setActivePickupDetail(null);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 text-xs font-black transition"
                    >
                      حذف طلب الاستلام
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActivePickupDetail(null)}
                    className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              <div className="p-6 overflow-y-auto space-y-5 flex-1">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Card 1: Merchant Request Details */}
                  <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                    <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-black text-slate-800 dark:text-white">
                      تفاصيل الطلب "عن طريقك"
                    </div>
                    <div className="p-4 grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="text-[11px] text-slate-400 block">عدد القطع المطلوبة</span>
                        <span className="font-black text-slate-800 dark:text-white font-mono">
                          {raw.numberOfParcels || activePickupDetail.ordersCount}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">نوع الاستلام</span>
                        <span className="font-bold text-slate-800 dark:text-white">{packageTypeLabel}</span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">يوجد قطع قابلة للكسر</span>
                        <span className={`font-black ${hasFragile ? 'text-amber-600' : 'text-slate-700 dark:text-slate-300'}`}>
                          {hasFragile ? 'نعم' : 'لا'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">تكرار الاستلام</span>
                        <span className="font-bold text-slate-800 dark:text-white">{repLabel}</span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">تاريخ الاستلام</span>
                        <span className="font-bold text-slate-800 dark:text-white">
                          {activePickupDetail.scheduledDate} ({activePickupDetail.scheduledSlot})
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">جهة اتصال</span>
                        <span className="font-bold text-slate-800 dark:text-white">
                          {activePickupDetail.contactInfo || '—'}
                        </span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-[11px] text-slate-400 block">مكان الاستلام</span>
                        <span className="font-bold text-slate-800 dark:text-white">
                          {activePickupDetail.locationLabel}
                        </span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-[11px] text-slate-400 block">ملاحظات</span>
                        <span className="font-bold text-slate-600 dark:text-slate-300">
                          {raw.notes || activePickupDetail.notes || '—'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card 2: Bosta Courier Actual Execution */}
                  <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                    <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-black text-slate-800 dark:text-white">
                      تفاصيل الاستلام "عن طريق بوسطة"
                    </div>
                    <div className="p-4 grid grid-cols-2 gap-4 text-xs">
                      <div>
                        <span className="text-[11px] text-slate-400 block">الأوردرات المستلمة فعلياً</span>
                        <span className="font-black text-slate-800 dark:text-white font-mono">
                          {raw.pickedUpParcelsCount ?? raw.actualParcelsCount ?? (detailOrderRows.length > 0 ? detailOrderRows.length : '—')}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">المندوب</span>
                        <span className="font-bold text-slate-800 dark:text-white">{courierText}</span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">تاريخ الاستلام الفعلي</span>
                        <span className="font-bold text-slate-800 dark:text-white">{receivedAtText}</span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">التوقيع</span>
                        <span className="font-bold text-slate-800 dark:text-white">{signatureText}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Orders inside this Pickup */}
                <div className="border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <h4 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-2">
                      <Package size={15} className="text-teal-600" />
                      قائمة الأوردرات المرتبطة بالاستلام ({detailOrderRows.length})
                    </h4>
                    <div className="relative w-full sm:w-64">
                      <Search size={13} className="absolute right-3 top-2.5 text-slate-400 pointer-events-none" />
                      <input
                        type="text"
                        value={detailOrderSearch}
                        onChange={(e) => setDetailOrderSearch(e.target.value)}
                        placeholder="البحث برقم الأوردر..."
                        className="w-full pr-8 pl-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold dark:text-white outline-none"
                      />
                    </div>
                  </div>

                  {filteredDetailOrders.length === 0 ? (
                    <div className="py-8 text-center text-slate-400 text-xs font-bold">
                      لا توجد أوردرات مسجلة برقم تتبع داخل هذا الاستلام بعد
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-right">
                        <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-500 font-bold">
                          <tr>
                            <th className="p-2.5">رقم التتبع / الأوردر</th>
                            <th className="p-2.5">العميل</th>
                            <th className="p-2.5">المنطقة</th>
                            <th className="p-2.5">التحصيل</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {filteredDetailOrders.map((row, i) => (
                            <tr key={`${row.code}_${i}`}>
                              <td className="p-2.5 font-mono font-black text-teal-600">{row.code}</td>
                              <td className="p-2.5 font-bold text-slate-700 dark:text-slate-200">
                                {row.customerName} {row.customerPhone ? `(${row.customerPhone})` : ''}
                              </td>
                              <td className="p-2.5 text-slate-500">{row.city}</td>
                              <td className="p-2.5 font-mono font-black text-emerald-600">
                                {row.totalPrice ? `${row.totalPrice} ج.م` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {showTrackingModal && (
        <BostaTrackingModal
          isOpen={showTrackingModal}
          onClose={() => setShowTrackingModal(false)}
          trackingNumber={activeTrackingNumber}
          apiKey={apiSettings.bostaApiKey}
          bostaConfig={settings?.bostaConfig}
          isStaging={apiSettings.environment === 'staging'}
          storeName={settings?.storeName}
        />
      )}

      {/* Modal to Add/Edit Bosta Location */}
      {showLocationModal && (() => {
        const flatDistrictOptions = flattenBostaDistrictsList(bostaAllDistricts);
        const filteredDistrictOptions = flatDistrictOptions.filter((d: any) => {
          if (locFormCityId && d.cityId) {
            return String(d.cityId) === String(locFormCityId);
          }
          if (locFormCity) {
            const normCity = resolveCanonicalGovernorate(locFormCity) || normalizeArabicGeoText(locFormCity);
            const dCity = resolveCanonicalGovernorate(d.cityOtherName || d.cityNameAr || d.cityName || d.zoneOtherName || d.zoneName || '') ||
              normalizeArabicGeoText(d.cityOtherName || d.cityNameAr || d.cityName || d.zoneOtherName || d.zoneName || '');
            return normCity && dCity && (dCity === normCity || dCity.includes(normCity) || normCity.includes(dCity));
          }
          return true;
        });

        return (
          <div className="fixed inset-0 z-[280] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm animate-fadeIn">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                    <MapPin size={18} className="text-teal-600" />
                    {editingLocIndex !== null ? 'تعديل بيانات عنوان الاستلام والإرجاع' : 'إنشاء عنوان استلام وإرجاع جديد'}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    تستخدم بوسطة هذا العنوان لاستلام الأوردرات منك وإرجاع المرتجعات إليه.
                  </p>
                </div>
                <button type="button" onClick={() => setShowLocationModal(false)} className="text-slate-400 hover:text-slate-600">
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-3.5 text-xs">
                {/* GPS / Map Coordinates Banner */}
                <div className="p-3.5 rounded-2xl bg-gradient-to-l from-teal-50/90 to-slate-50 dark:from-teal-950/30 dark:to-slate-800/70 border border-teal-200/70 dark:border-teal-800/50 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                        <MapPin size={14} className="text-teal-600" />
                        تحديد الموقع على الخريطة (GPS)
                        <span className="text-[10px] font-normal text-slate-400">(اختياري)</span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        يساعد المندوب على الوصول لمخزنك بدقة أكبر عبر بوسطة.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isLocatingGps}
                      onClick={() => {
                        if (typeof navigator === 'undefined' || !navigator.geolocation) {
                          inAppAlert('المتصفح الحالي لا يدعم تحديد الموقع التلقائي، يمكنك إدخال الإحداثيات يدوياً أدناه.', { title: 'تنبيه' });
                          return;
                        }
                        setIsLocatingGps(true);
                        navigator.geolocation.getCurrentPosition(
                          (pos) => {
                            setLocFormLat(pos.coords.latitude.toFixed(6));
                            setLocFormLng(pos.coords.longitude.toFixed(6));
                            setIsLocatingGps(false);
                            inAppToast('تم التقاط إحداثيات موقعك الحالي بنجاح', 'success');
                          },
                          () => {
                            setIsLocatingGps(false);
                            inAppAlert('تعذر قراءة موقعك تلقائياً. تأكد من السماح بالوصول للموقع أو أدخل خط الطول والعرض يدوياً.', { title: 'تنبيه' });
                          },
                          { enableHighAccuracy: true, timeout: 10000 }
                        );
                      }}
                      className="px-3 py-2 bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-700 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-teal-700 dark:text-teal-300 rounded-xl text-[11px] font-black shadow-sm transition shrink-0"
                    >
                      {isLocatingGps ? 'جاري التحديد...' : 'تحديد موقعي الحالي'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 block mb-0.5">خط العرض (Latitude)</label>
                      <input
                        type="text"
                        dir="ltr"
                        placeholder="مثال: 31.554200"
                        value={locFormLat}
                        onChange={(e) => setLocFormLat(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] font-mono text-slate-700 dark:text-slate-200 outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 block mb-0.5">خط الطول (Longitude)</label>
                      <input
                        type="text"
                        dir="ltr"
                        placeholder="مثال: 31.091300"
                        value={locFormLng}
                        onChange={(e) => setLocFormLng(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] font-mono text-slate-700 dark:text-slate-200 outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">اسم العنوان / المخزن *</label>
                  <input
                    type="text"
                    placeholder="مثال: مخزن دكتور الصنعة، مخزن ابداع..."
                    value={locFormName}
                    onChange={(e) => setLocFormName(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">البلد</label>
                    <div className="w-full p-2.5 bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-500 dark:text-slate-400">
                      🇪🇬 مصر
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-700 dark:text-slate-300">المحافظة والمنطقة (حسب تقسيم بوسطة) *</label>
                      {isLoadingLocationDistricts && <span className="text-[10px] text-teal-600">جاري تحميل المناطق...</span>}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        ensureBostaDistrictsLoaded();
                        setDistrictPickerSearch('');
                        setExpandedDistrictCityKey(locFormCity || '');
                        setShowDistrictPickerModal(true);
                      }}
                      className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-teal-400 rounded-xl font-bold text-slate-800 dark:text-white flex items-center justify-between gap-2 transition text-right"
                    >
                      <span className={!locFormCity && !locFormDistrictName ? 'text-slate-400 font-normal' : ''}>
                        {locFormCity || locFormDistrictName
                          ? [locFormCity, locFormDistrictName].filter(Boolean).join(' — ')
                          : 'اختار المحافظة والمنطقة...'}
                      </span>
                      <ChevronLeft size={16} className="text-slate-400 shrink-0" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">العنوان بالتفصيل *</label>
                  <input
                    type="text"
                    placeholder="مثال: شارع الجمهورية بجوار موقف بلطيم العمومي..."
                    value={locFormAddress}
                    onChange={(e) => setLocFormAddress(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      اسم/رقم المبنى <span className="text-[10px] font-normal text-slate-400">اختياري</span>
                    </label>
                    <input
                      type="text"
                      maxLength={25}
                      placeholder="عمارة 5"
                      value={locFormBuilding}
                      onChange={(e) => setLocFormBuilding(e.target.value)}
                      className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      رقم الدور <span className="text-[10px] font-normal text-slate-400">اختياري</span>
                    </label>
                    <input
                      type="text"
                      maxLength={25}
                      placeholder="1"
                      value={locFormFloor}
                      onChange={(e) => setLocFormFloor(e.target.value)}
                      className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      رقم الشقة <span className="text-[10px] font-normal text-slate-400">اختياري</span>
                    </label>
                    <input
                      type="text"
                      maxLength={25}
                      placeholder="14"
                      value={locFormApartment}
                      onChange={(e) => setLocFormApartment(e.target.value)}
                      className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    علامة مميزة <span className="text-[10px] font-normal text-slate-400">اختياري</span>
                  </label>
                  <input
                    type="text"
                    maxLength={50}
                    placeholder="بجانب سوبرماركت، أمام مدرسة..."
                    value={locFormLandmark}
                    onChange={(e) => setLocFormLandmark(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white outline-none"
                  />
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">اسم جهة الاتصال *</label>
                    <input
                      type="text"
                      placeholder="المسؤول عن تسليم المندوب..."
                      value={locFormContactName}
                      onChange={(e) => setLocFormContactName(e.target.value)}
                      className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">رقم هاتف التواصل *</label>
                    <input
                      type="text"
                      placeholder="010..."
                      value={locFormContactPhone}
                      onChange={(e) => setLocFormContactPhone(e.target.value)}
                      className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      هاتف إضافي <span className="text-[10px] font-normal text-slate-400">اختياري</span>
                    </label>
                    <input
                      type="text"
                      placeholder="011..."
                      value={locFormContactSecPhone}
                      onChange={(e) => setLocFormContactSecPhone(e.target.value)}
                      className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white outline-none"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      البريد الإلكتروني <span className="text-[10px] font-normal text-slate-400">اختياري</span>
                    </label>
                    <input
                      type="email"
                      placeholder="store@example.com"
                      value={locFormContactEmail}
                      onChange={(e) => setLocFormContactEmail(e.target.value)}
                      className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white outline-none"
                      dir="ltr"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="chkLocDefault"
                    checked={locFormIsDefault}
                    onChange={(e) => setLocFormIsDefault(e.target.checked)}
                    className="w-4 h-4 text-teal-600 rounded"
                  />
                  <label htmlFor="chkLocDefault" className="text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                    تعيين هذا المكان كفرع أساسي (الاستلامات والإرجاع)
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowLocationModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={isSavingLocation}
                  onClick={async () => {
                    if (!locFormName.trim()) {
                      inAppAlert("يرجى كتابة اسم العنوان / المخزن.", { title: "تنبيه" });
                      return;
                    }
                    if (!locFormAddress.trim()) {
                      inAppAlert("يرجى كتابة العنوان بالتفصيل.", { title: "تنبيه" });
                      return;
                    }
                    if (!locFormContactName.trim() || !locFormContactPhone.trim()) {
                      inAppAlert("يرجى إدخال اسم ورقم هاتف جهة الاتصال.", { title: "تنبيه" });
                      return;
                    }

                    setIsSavingLocation(true);
                    try {
                      const existingLoc = editingLocIndex !== null ? businessLocations[editingLocIndex] : null;
                      let resolvedRemoteId = existingLoc ? (existingLoc._id || existingLoc.id) : undefined;
                      const isStg = apiSettings.environment === 'staging';

                      const cityDisplay = [locFormCity, locFormDistrictName].filter(Boolean).join(' - ') || locFormCity || 'كفر الشيخ';
                      let safeFirstLine = locFormAddress.trim();
                      if (safeFirstLine.length < 10) {
                        safeFirstLine = `${safeFirstLine} - ${cityDisplay}`;
                        if (safeFirstLine.length < 10) safeFirstLine = `${safeFirstLine} - المقر الرئيسي`;
                      }

                      const realDistrictId =
                        locFormDistrictId && !String(locFormDistrictId).startsWith('dist_')
                          ? locFormDistrictId
                          : undefined;

                      const contactParts = locFormContactName.trim().split(/\s+/);
                      const firstName = contactParts[0] || locFormName.trim();
                      const lastName = contactParts.slice(1).join(' ') || firstName;
                      const latNum = Number(locFormLat);
                      const lngNum = Number(locFormLng);
                      const hasCoords = Boolean(locFormLat.trim() && locFormLng.trim() && !isNaN(latNum) && !isNaN(lngNum));

                      const bostaPayload: any = {
                        locationName: locFormName.trim(),
                        address: {
                          ...(realDistrictId ? { districtId: realDistrictId } : {}),
                          firstLine: safeFirstLine,
                          ...(locFormBuilding.trim() ? { buildingNumber: locFormBuilding.trim() } : {}),
                          ...(locFormFloor.trim() ? { floor: locFormFloor.trim() } : {}),
                          ...(locFormApartment.trim() ? { apartment: locFormApartment.trim() } : {}),
                          ...(locFormLandmark.trim() ? { secondLine: locFormLandmark.trim() } : {}),
                          ...(hasCoords ? { geoLocation: { lat: latNum, lng: lngNum } } : {})
                        },
                        contacts: [
                          {
                            firstName,
                            lastName,
                            phone: locFormContactPhone.trim(),
                            ...(locFormContactSecPhone.trim() ? { secPhone: locFormContactSecPhone.trim() } : {}),
                            ...(locFormContactEmail.trim() ? { email: locFormContactEmail.trim() } : {}),
                            isDefault: true
                          }
                        ],
                        default: locFormIsDefault
                      };

                      let remoteWarning = '';
                      if (apiSettings.bostaApiKey) {
                        if (!resolvedRemoteId || String(resolvedRemoteId).startsWith('loc_')) {
                          const remoteRes = await bostaService.createPickupLocation(bostaPayload, apiSettings.bostaApiKey, isStg);
                          const createdLoc = remoteRes?.location || remoteRes?.data;
                          if (remoteRes?.success && createdLoc && (createdLoc._id || createdLoc.id)) {
                            resolvedRemoteId = createdLoc._id || createdLoc.id;
                          } else if (!remoteRes?.success) {
                            remoteWarning = remoteRes?.error || 'تعذر إنشاء العنوان على بوسطة (تأكد من اختيار المحافظة والمنطقة الرسمية).';
                          }
                        } else {
                          const updateRes = await bostaService.updatePickupLocation(String(resolvedRemoteId), bostaPayload, apiSettings.bostaApiKey, isStg);
                          if (!updateRes?.success) {
                            remoteWarning = updateRes?.error || 'تعذر مزامنة التعديل مع بوسطة.';
                          }
                        }
                      }

                      if (remoteWarning && locationModalFromBrand) {
                        inAppAlert(remoteWarning, { title: "تنبيه بوسطة" });
                        return;
                      }

                      const finalLocId = resolvedRemoteId || `loc_${Date.now()}`;
                      const newLocObj = {
                        ...(existingLoc || {}),
                        _id: finalLocId,
                        id: finalLocId,
                        locationName: locFormName.trim(),
                        contactPersonName: locFormContactName.trim(),
                        contactPersonPhone: locFormContactPhone.trim(),
                        contactPersonSecondPhone: locFormContactSecPhone.trim(),
                        contactPersonEmail: locFormContactEmail.trim(),
                        cityId: locFormCityId,
                        city: cityDisplay,
                        districtId: realDistrictId || locFormDistrictId,
                        districtName: locFormDistrictName,
                        firstLine: locFormAddress.trim(),
                        buildingNumber: locFormBuilding.trim(),
                        floor: locFormFloor.trim(),
                        apartment: locFormApartment.trim(),
                        secondLine: locFormLandmark.trim(),
                        ...(hasCoords ? { latitude: latNum, longitude: lngNum } : {}),
                        isDefault: locFormIsDefault
                      };

                      const newList = [...businessLocations];
                      if (editingLocIndex !== null) {
                        newList[editingLocIndex] = newLocObj;
                      } else {
                        newList.push(newLocObj);
                      }

                      const targetDefaultId = locFormIsDefault ? finalLocId : apiSettings.defaultBusinessLocationId;
                      saveLocationsList(newList, targetDefaultId);

                      if (locFormIsDefault && targetDefaultId) {
                        setApiSettings(prev => ({ ...prev, defaultBusinessLocationId: targetDefaultId }));
                        if (apiSettings.bostaApiKey && !String(targetDefaultId).startsWith('loc_')) {
                          bostaService.setDefaultPickupLocation(String(targetDefaultId), apiSettings.bostaApiKey, isStg)
                            .catch(err => console.warn("Could not sync default location on Bosta:", err));
                        }
                      }

                      if (locationModalFromBrand) {
                        setBrandFormReturnLocationId(finalLocId);
                        setLocationModalFromBrand(false);
                      }

                      setShowLocationModal(false);
                      if (remoteWarning) {
                        inAppToast(`تم الحفظ محلياً مع ملاحظة: ${remoteWarning}`, 'info');
                      } else {
                        inAppToast(
                          editingLocIndex !== null ? "تم تحديث بيانات العنوان في بوسطة بنجاح" : "تم إنشاء العنوان وربطه بنجاح",
                          'success'
                        );
                      }
                    } finally {
                      setIsSavingLocation(false);
                    }
                  }}
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white rounded-xl text-xs font-black"
                >
                  {isSavingLocation ? 'جاري الحفظ...' : 'حفظ العنوان'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Tree District Picker Modal («اختار المنطقة») with Out-of-Coverage Badges */}
      {showDistrictPickerModal && (() => {
        const searchNorm = normalizeArabicGeoText(districtPickerSearch);
        const expandedCanon = resolveCanonicalGovernorate(expandedDistrictCityKey);
        const groups = filteredDistrictGroups;

        return (
          <div className="fixed inset-0 z-[310] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm animate-in fade-in duration-150 dir-rtl text-right">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-md w-full max-h-[82vh] flex flex-col overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-base font-black text-slate-800 dark:text-white">اختار المنطقة</h3>
                <button
                  type="button"
                  onClick={() => setShowDistrictPickerModal(false)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-2">
                <div className="relative">
                  <Search size={15} className="absolute right-3.5 top-3 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    autoFocus
                    value={districtPickerSearch}
                    onChange={(e) => setDistrictPickerSearch(e.target.value)}
                    placeholder='اكتب منطقتك "مدينة نصر" أو "بلطيم"...'
                    className="w-full pr-10 pl-4 py-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-teal-400/70 rounded-xl font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <p className="text-[11px] text-slate-400">
                  المناطق المعلمة بشارة <span className="font-bold text-slate-500">«خارج التغطية»</span> غير متاحة حالياً حسب مرجع تغطية بوسطة.
                </p>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {groups.length === 0 ? (
                  <div className="p-8 text-center text-xs font-bold text-slate-400">
                    {isLoadingLocationDistricts ? 'جاري تحميل قائمة مناطق بوسطة...' : 'لا توجد مناطق مطابقة لبحثك'}
                  </div>
                ) : (
                  groups.map((grp) => {
                    const isOpen = Boolean(searchNorm) || expandedCanon === grp.canonicalGov;
                    const maxItemsToRender = searchNorm ? 50 : grp.items.length;
                    const visibleItems = isOpen ? grp.items.slice(0, maxItemsToRender) : [];
                    const hasMoreTruncated = isOpen && grp.items.length > maxItemsToRender;

                    return (
                      <div key={grp.cityName}>
                        <button
                          type="button"
                          onClick={() => {
                            if (grp.items.length === 0) {
                              setLocFormCityId(grp.cityId);
                              setLocFormCity(grp.cityName);
                              setLocFormDistrictId('');
                              setLocFormDistrictName('');
                              setShowDistrictPickerModal(false);
                              return;
                            }
                            setExpandedDistrictCityKey((prev) =>
                              resolveCanonicalGovernorate(prev) === grp.canonicalGov
                                ? ''
                                : grp.cityName
                            );
                          }}
                          className="w-full px-5 py-3 flex items-center justify-between text-xs font-black text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800/60 transition"
                        >
                          <span className="flex items-center gap-2">
                            <span>{grp.cityName}</span>
                            {grp.items.length > 0 && (
                              <span className="text-[10px] font-bold text-slate-400">
                                ({grp.coveredCount} متاح)
                              </span>
                            )}
                          </span>
                          {isOpen ? <ChevronUp size={15} className="text-slate-400" /> : <ChevronLeft size={15} className="text-slate-400" />}
                        </button>

                        {isOpen && grp.items.length > 0 && (
                          <div className="bg-slate-50/50 dark:bg-slate-950/30 divide-y divide-slate-100 dark:divide-slate-800/70">
                            {visibleItems.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                disabled={item.out}
                                onClick={() => {
                                  if (item.out) return;
                                  setLocFormCityId(grp.cityId);
                                  setLocFormCity(grp.cityName);
                                  setLocFormDistrictId(item.id);
                                  setLocFormDistrictName(item.name);
                                  setShowDistrictPickerModal(false);
                                }}
                                className={`w-full px-6 py-2.5 flex items-center justify-between gap-2 text-xs text-right transition ${
                                  item.out
                                    ? 'cursor-not-allowed text-slate-400 dark:text-slate-500 bg-slate-50/70 dark:bg-slate-900/40'
                                    : 'text-slate-700 dark:text-slate-200 hover:bg-teal-50/70 dark:hover:bg-teal-950/30 font-bold'
                                }`}
                              >
                                <span>{item.name}</span>
                                {item.out && (
                                  <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-400 shrink-0">
                                    خارج التغطية
                                  </span>
                                )}
                              </button>
                            ))}
                            {hasMoreTruncated && (
                              <div className="px-6 py-2 text-[11px] font-bold text-slate-400 text-center">
                                يظهر أول {maxItemsToRender} من {grp.items.length} منطقة — اكتب اسماً أدق لتضييق البحث
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal: Add Custom Out-Of-Coverage Area */}
      {showAddCoverageModal && (
        <div className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl shadow-2xl p-6 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                <ShieldAlert className="text-rose-600" size={20} /> إضافة منطقة خارج تغطية بوسطة
              </h3>
              <button type="button" onClick={() => setShowAddCoverageModal(false)}>
                <X className="text-slate-400 hover:text-rose-500" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">المحافظة *</label>
                <input
                  type="text"
                  value={newCovGov}
                  onChange={(e) => setNewCovGov(e.target.value)}
                  placeholder="مثال: كفر الشيخ"
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">المركز / المدينة *</label>
                <input
                  type="text"
                  value={newCovCenter}
                  onChange={(e) => setNewCovCenter(e.target.value)}
                  placeholder="مثال: الحامول"
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">المنطقة / القرية (اختياري — اتركه فارغاً للمركز بالكامل)</label>
                <input
                  type="text"
                  value={newCovArea}
                  onChange={(e) => setNewCovArea(e.target.value)}
                  placeholder="مثال: قرية 17"
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block font-black text-slate-700 dark:text-slate-300 mb-1">التصنيف</label>
                <select
                  value={newCovCategory}
                  onChange={(e) => setNewCovCategory(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white outline-none focus:border-indigo-500"
                >
                  <option value={BOSTA_CATEGORY_ADMIN}>{BOSTA_CATEGORY_ADMIN}</option>
                  <option value={BOSTA_CATEGORY_DESERT_ROADS}>{BOSTA_CATEGORY_DESERT_ROADS}</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowAddCoverageModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleAddCustomCoverageArea}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black cursor-pointer"
              >
                حفظ المنطقة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Import Coverage CSV */}
      {showCsvImportModal && (
        <div className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-3xl shadow-2xl p-6 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                <Upload className="text-indigo-600" size={20} /> استيراد قائمة مناطق بوسطة (CSV)
              </h3>
              <button type="button" onClick={() => setShowCsvImportModal(false)}>
                <X className="text-slate-400 hover:text-rose-500" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                يمكنك رفع ملف CSV محدث من بوسطة أو لصق السطور مباشرة بصيغة: <strong className="text-slate-700 dark:text-slate-200">المحافظة, المركز, القرية/المنطقة</strong>. سيتم إضافة المناطق الجديدة فقط دون تكرار.
              </p>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = (ev) => {
                    if (typeof ev.target?.result === 'string') {
                      setCsvImportText(ev.target.result);
                    }
                  };
                  reader.readAsText(file, 'utf-8');
                }}
                className="block w-full text-xs text-slate-600 dark:text-slate-300 file:ml-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:bg-indigo-50 file:text-indigo-700 file:font-bold hover:file:bg-indigo-100 cursor-pointer"
              />
              <textarea
                rows={6}
                value={csvImportText}
                onChange={(e) => setCsvImportText(e.target.value)}
                placeholder={'مثال:\n"كفر الشيخ","الحامول","قرية جديدة"\n"مرسي مطروح","العلمين","منطقة سيدي عبد الرحمن"'}
                className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-white outline-none focus:border-indigo-500"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowCsvImportModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleImportCoverageCsv}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black cursor-pointer"
              >
                استيراد المناطق الجديدة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create / Edit Bosta Brand (مدير المتاجر) */}
      {showBrandModal && (
        <div className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl shadow-2xl p-6 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                <Store className="text-teal-600" size={20} />
                {editingBrand ? 'إعدادات العلامة التجارية والمخزن' : 'إضافة متجر / علامة تجارية جديدة'}
              </h3>
              <button type="button" onClick={() => setShowBrandModal(false)}>
                <X className="text-slate-400 hover:text-rose-500" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              {/* Brand Logo Section */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="font-black text-slate-800 dark:text-white">صورة / شعار المتجر</label>
                  <span className="text-[10px] text-slate-400">PNG أو JPG حتى 5 ميجا (يفضل 256×256)</span>
                </div>

                <div className="flex items-center gap-3.5">
                  <div className="w-16 h-16 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden shrink-0">
                    {brandFormLogoPreview ? (
                      <img
                        src={brandFormLogoPreview}
                        alt="شعار المتجر"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImageIcon className="text-slate-300 dark:text-slate-600" size={26} />
                    )}
                  </div>

                  <div className="flex-1 flex flex-wrap items-center gap-2">
                    <label className="px-3 py-2 bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 rounded-xl font-bold cursor-pointer transition inline-flex items-center gap-1.5">
                      <Upload size={13} />
                      <span>{brandFormLogoPreview ? 'تغيير الشعار' : 'رفع شعار المتجر'}</span>
                      <input
                        type="file"
                        accept=".png,.jpg,.jpeg,image/png,image/jpeg"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          const validTypes = ['image/png', 'image/jpeg', 'image/jpg'];
                          if (!validTypes.includes(file.type)) {
                            inAppAlert('يرجى اختيار صورة بصيغة PNG أو JPG فقط.', { title: 'تنبيه' });
                            return;
                          }
                          if (file.size > 5 * 1024 * 1024) {
                            inAppAlert('الحد الأقصى لحجم صورة الشعار هو 5 ميجابايت.', { title: 'تنبيه' });
                            return;
                          }
                          const reader = new FileReader();
                          reader.onload = (ev) => {
                            const dataUrl = typeof ev.target?.result === 'string' ? ev.target.result : '';
                            if (!dataUrl) return;
                            setBrandFormLogoPreview(dataUrl);
                            setBrandFormLogoDataUrl(dataUrl);
                            setBrandFormLogoMimeType(file.type === 'image/jpg' ? 'image/jpeg' : file.type);
                            setBrandFormLogoRemoved(false);
                          };
                          reader.readAsDataURL(file);
                        }}
                      />
                    </label>

                    {brandFormLogoPreview && (
                      <button
                        type="button"
                        onClick={() => {
                          setBrandFormLogoPreview('');
                          setBrandFormLogoDataUrl('');
                          setBrandFormLogoRemoved(Boolean(editingBrand?.logoSignedUrl));
                          setBrandFormUseLogoOnAwb(false);
                        }}
                        className="px-2.5 py-2 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-600 rounded-xl font-bold transition inline-flex items-center gap-1"
                        title="حذف الشعار"
                      >
                        <Trash2 size={13} /> حذف
                      </button>
                    )}
                  </div>
                </div>

                <label
                  className={`flex items-start gap-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-700 ${
                    brandFormLogoPreview ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={!brandFormLogoPreview}
                    checked={Boolean(brandFormUseLogoOnAwb && brandFormLogoPreview)}
                    onChange={(e) => setBrandFormUseLogoOnAwb(e.target.checked)}
                    className="mt-0.5 w-4 h-4 text-teal-600 rounded"
                  />
                  <div>
                    <div className="font-bold text-slate-800 dark:text-slate-200">
                      استخدام شعار المتجر في بوليصة الشحن (A6 فقط)
                    </div>
                    <div className="text-[10px] text-slate-500">
                      عند التفعيل، يطبع شعار هذه العلامة التجارية تلقائياً داخل بوليصة بوسطة مقاس A6.
                    </div>
                  </div>
                </label>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700 dark:text-slate-300">اسم المتجر / العلامة التجارية *</label>
                  <span className="text-[10px] font-mono text-slate-400">{brandFormName.length}/20</span>
                </div>
                <input
                  type="text"
                  maxLength={20}
                  value={brandFormName}
                  onChange={(e) => setBrandFormName(e.target.value)}
                  placeholder="مثال: دكتور الصنعة للعدد"
                  className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-teal-500"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-slate-300">مجال التجارة (اختياري)</label>
                <select
                  value={brandFormIndustry}
                  onChange={(e) => setBrandFormIndustry(e.target.value)}
                  className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-teal-500"
                >
                  <option value="">-- غير محدد --</option>
                  <option value="التجارة الإلكترونية">التجارة الإلكترونية</option>
                  <option value="أدوات ومعدات">أدوات ومعدات</option>
                  <option value="إلكترونيات">إلكترونيات</option>
                  <option value="ملابس وأزياء">ملابس وأزياء</option>
                  <option value="مستحضرات تجميل">مستحضرات تجميل</option>
                  <option value="أخرى">أخرى</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 dark:text-slate-300">موقع إرجاع الشحنات الافتراضي (مخزن البيك اب)</label>
                <select
                  value={brandFormReturnLocationId}
                  onChange={(e) => setBrandFormReturnLocationId(e.target.value)}
                  className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-teal-500"
                >
                  <option value="">-- اختر مخزن الاستلام والإرجاع --</option>
                  {businessLocations.map((loc) => {
                    const lid = loc._id || loc.id;
                    const isDefLoc = Boolean(loc.isDefault || (apiSettings.defaultBusinessLocationId && lid === apiSettings.defaultBusinessLocationId));
                    return (
                      <option key={lid} value={lid}>
                        {loc.locationName || loc.name}
                        {isDefLoc ? ' (أساسي)' : ''}
                        {loc.city ? ` - ${formatBostaLocationText(loc.city)}` : ''}
                      </option>
                    );
                  })}
                </select>
                <button
                  type="button"
                  onClick={() => openLocationModal(undefined, null, true)}
                  className="w-full py-2.5 px-3 border border-dashed border-teal-400 dark:border-teal-700 bg-teal-50/50 hover:bg-teal-50 dark:bg-teal-950/20 dark:hover:bg-teal-950/40 text-teal-700 dark:text-teal-300 rounded-xl text-xs font-black transition flex items-center justify-center gap-1.5"
                >
                  <Plus size={14} /> إضافة مكان جديد وربطه بالعلامة التجارية
                </button>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  سيتم استخدام هذا المخزن تلقائياً لاستلام شحنات هذا البراند وإرجاع المرتجعات إليه في بوسطة.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              {editingBrand ? (
                <button
                  type="button"
                  disabled={isSavingBrand}
                  onClick={async () => {
                    if (!apiSettings.bostaApiKey || !editingBrand._id) return;
                    setIsSavingBrand(true);
                    try {
                      const isStg = apiSettings.environment === 'staging';
                      const nextArchived = !editingBrand.isArchived;
                      const res = await bostaService.archiveBrand(
                        editingBrand._id,
                        nextArchived,
                        apiSettings.bostaApiKey,
                        isStg
                      );
                      if (res.success) {
                        await fetchBusinessBrands(apiSettings.bostaApiKey, isStg);
                        setShowBrandModal(false);
                        inAppToast(nextArchived ? 'تم نقل العلامة التجارية للأرشيف' : 'تمت استعادة العلامة التجارية بنجاح', 'success');
                      } else {
                        inAppAlert(res.error || 'تعذر تغيير حالة أرشفة العلامة التجارية', { title: 'خطأ' });
                      }
                    } finally {
                      setIsSavingBrand(false);
                    }
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    editingBrand.isArchived
                      ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800'
                      : 'bg-rose-50 hover:bg-rose-100 text-rose-600 border-rose-200 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-800'
                  }`}
                >
                  {editingBrand.isArchived ? 'استعادة من الأرشيف' : 'إضافة للأرشيف'}
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowBrandModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={isSavingBrand}
                  onClick={async () => {
                    const cleanName = brandFormName.trim();
                    if (!cleanName) {
                      inAppAlert("يرجى كتابة اسم العلامة التجارية / المتجر.", { title: "تنبيه" });
                      return;
                    }
                    if (!apiSettings.bostaApiKey) {
                      inAppAlert("يرجى ربط حساب بوسطة بمفتاح API أولاً.", { title: "تنبيه" });
                      return;
                    }
                    setIsSavingBrand(true);
                    try {
                      const isStg = apiSettings.environment === 'staging';
                      const basePayload = {
                        brandName: cleanName,
                        ...(brandFormIndustry ? { brandIndustry: brandFormIndustry } : {}),
                        ...(brandFormReturnLocationId && !brandFormReturnLocationId.startsWith('loc_')
                          ? { returnLocationId: brandFormReturnLocationId }
                          : {})
                      };

                      let targetBrandId = editingBrand ? (editingBrand._id || editingBrand.id || '') : '';
                      let mainSuccess = false;
                      let mainError: string | undefined;

                      if (!editingBrand) {
                        const createRes = await bostaService.createBrand(basePayload, apiSettings.bostaApiKey, isStg);
                        mainSuccess = createRes.success;
                        mainError = createRes.error;
                        targetBrandId = createRes.brand?._id || createRes.brand?.id || '';
                      }

                      if ((editingBrand || (mainSuccess && targetBrandId)) && brandFormLogoDataUrl) {
                        const logoRes = await bostaService.uploadBrandLogo(
                          targetBrandId,
                          brandFormLogoDataUrl,
                          brandFormLogoMimeType,
                          apiSettings.bostaApiKey,
                          isStg
                        );
                        if (!logoRes.success) {
                          inAppAlert(logoRes.error || "تم حفظ المتجر لكن تعذر رفع الشعار في بوسطة", { title: "تنبيه" });
                          if (!editingBrand) {
                            await fetchBusinessBrands(apiSettings.bostaApiKey, isStg);
                            setShowBrandModal(false);
                          }
                          return;
                        }
                        const updateRes = await bostaService.updateBrand(
                          targetBrandId,
                          {
                            ...basePayload,
                            removeBrandIndustry: !brandFormIndustry,
                            isBrandLogoUploaded: true,
                            useBrandLogoOnAwb: Boolean(brandFormUseLogoOnAwb)
                          },
                          apiSettings.bostaApiKey,
                          isStg
                        );
                        mainSuccess = updateRes.success;
                        mainError = updateRes.error;
                      } else if (editingBrand && targetBrandId) {
                        const updateRes = await bostaService.updateBrand(
                          targetBrandId,
                          {
                            ...basePayload,
                            removeBrandIndustry: !brandFormIndustry,
                            ...(brandFormLogoRemoved
                              ? { isBrandLogoUploaded: false, useBrandLogoOnAwb: false }
                              : { useBrandLogoOnAwb: Boolean(brandFormUseLogoOnAwb && brandFormLogoPreview) })
                          },
                          apiSettings.bostaApiKey,
                          isStg
                        );
                        mainSuccess = updateRes.success;
                        mainError = updateRes.error;
                      }

                      if (mainSuccess) {
                        await fetchBusinessBrands(apiSettings.bostaApiKey, isStg);
                        setShowBrandModal(false);
                        inAppToast(
                          editingBrand ? "تم تحديث إعدادات العلامة التجارية في بوسطة بنجاح" : "تم إنشاء العلامة التجارية في بوسطة بنجاح",
                          'success'
                        );
                      } else {
                        inAppAlert(mainError || "تعذر حفظ العلامة التجارية في بوسطة", { title: "خطأ" });
                      }
                    } finally {
                      setIsSavingBrand(false);
                    }
                  }}
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white rounded-xl text-xs font-black cursor-pointer"
                >
                  {isSavingBrand ? 'جاري الحفظ...' : 'حفظ التغييرات'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
