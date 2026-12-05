import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  MapPin,
  CheckCircle2,
  RefreshCw,
  Search,
  Check,
  X,
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ListTree,
  Sparkles,
} from 'lucide-react';
import { bostaService, BostaCity, BostaDistrict } from '../utils/bostaService';
import { createBostaOutOfCoverageMatcher } from '../utils/bostaOutOfCoverage';
import { BostaConfig } from '../types';

interface BostaAddressValidatorProps {
  selectedCity?: string;
  selectedDistrictId?: string;
  selectedGovernorate?: string;
  selectedDistrictLabel?: string;
  customerAddress?: string;
  inlineMode?: boolean;
  bostaConfig?: BostaConfig;
  onSelectAddress: (data: {
    cityId?: string;
    cityNameAr?: string;
    cityName?: string;
    zoneId?: string;
    zoneNameAr?: string;
    zoneName?: string;
    districtId?: string;
    districtNameAr?: string;
    districtName?: string;
    formattedAddress?: string;
    isAutoMatch?: boolean;
    dropOffAvailability?: boolean;
  }) => void;
  className?: string;
}

const isRealBostaId = (value?: string) =>
  Boolean(
    value &&
      /^[A-Za-z0-9_-]{6,}$/.test(value) &&
      !/^(?:loc|dist|city_fallback|gov_fallback)_/i.test(value)
  );

const normalizeArabic = (str: string = '') => {
  return str
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/^محافظه\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
};

const formatBostaRowLabel = (dist: any): string => {
  const zoneLabel = String(dist.zoneNameAr || dist.zoneOtherName || dist.zoneName || '').trim();
  const distLabel = String(
    dist.districtNameAr || dist.districtOtherName || dist.nameAr || dist.districtName || dist.name || ''
  ).trim();
  if (!zoneLabel) return distLabel;
  if (!distLabel) return zoneLabel;
  if (normalizeArabic(zoneLabel) === normalizeArabic(distLabel)) return distLabel;
  return `${zoneLabel} - ${distLabel}`;
};

const COMPREHENSIVE_EGYPTIAN_DISTRICTS: BostaDistrict[] = [
  // كفر الشيخ
  { _id: 'dist_baltim', districtId: 'dist_baltim', districtNameAr: 'بلطيم', districtName: 'Baltim', zoneNameAr: 'بلطيم', zoneName: 'Baltim', cityNameAr: 'كفر الشيخ', cityId: 'kafr_el_sheikh' },
  { _id: 'dist_kafr_sheikh', districtId: 'dist_kafr_sheikh', districtNameAr: 'كفر الشيخ (المدينة)', districtName: 'Kafr El Sheikh City', zoneNameAr: 'كفر الشيخ', zoneName: 'Kafr El Sheikh', cityNameAr: 'كفر الشيخ', cityId: 'kafr_el_sheikh' },
  { _id: 'dist_desouk', districtId: 'dist_desouk', districtNameAr: 'دسوق', districtName: 'Desouk', zoneNameAr: 'دسوق', zoneName: 'Desouk', cityNameAr: 'كفر الشيخ', cityId: 'kafr_el_sheikh' },
  // القاهرة
  { _id: 'dist_tagamoa1', districtId: 'dist_tagamoa1', districtNameAr: 'التجمع الأول', districtName: 'First Settlement', zoneNameAr: 'القاهرة الجديدة', zoneName: 'New Cairo', cityNameAr: 'القاهرة', cityId: 'cairo' },
  { _id: 'dist_tagamoa5', districtId: 'dist_tagamoa5', districtNameAr: 'التجمع الخامس', districtName: 'Fifth Settlement', zoneNameAr: 'القاهرة الجديدة', zoneName: 'New Cairo', cityNameAr: 'القاهرة', cityId: 'cairo' },
  { _id: 'dist_nasr_city', districtId: 'dist_nasr_city', districtNameAr: 'مدينة نصر', districtName: 'Nasr City', zoneNameAr: 'مدينة نصر', zoneName: 'Nasr City', cityNameAr: 'القاهرة', cityId: 'cairo' },
  { _id: 'dist_maadi', districtId: 'dist_maadi', districtNameAr: 'المعادي', districtName: 'Maadi', zoneNameAr: 'المعادي', zoneName: 'Maadi', cityNameAr: 'القاهرة', cityId: 'cairo' },
  // الجيزة
  { _id: 'dist_october', districtId: 'dist_october', districtNameAr: '6 أكتوبر', districtName: '6th of October', zoneNameAr: '6 أكتوبر', zoneName: '6th of October', cityNameAr: 'الجيزة', cityId: 'giza' },
  { _id: 'dist_dokki', districtId: 'dist_dokki', districtNameAr: 'الدقي', districtName: 'Dokki', zoneNameAr: 'الدقي', zoneName: 'Dokki', cityNameAr: 'الجيزة', cityId: 'giza' },
  // الإسكندرية
  { _id: 'dist_smouha', districtId: 'dist_smouha', districtNameAr: 'سموحة', districtName: 'Smouha', zoneNameAr: 'سموحة', zoneName: 'Smouha', cityNameAr: 'الإسكندرية', cityId: 'alex' },
  // سوهاج
  { _id: 'dist_sohag_city', districtId: 'dist_sohag_city', districtNameAr: 'سوهاج', districtName: 'Sohag', zoneNameAr: 'سوهاج', zoneName: 'Sohag', cityNameAr: 'سوهاج', cityId: 'sohag' },
  // أسوان
  { _id: 'dist_aswan_city', districtId: 'dist_aswan_city', districtNameAr: 'مركز اسوان', districtName: 'Aswan', zoneNameAr: 'مركز اسوان', zoneName: 'Aswan', cityNameAr: 'اسوان', cityId: 'aswan' },
];

export const BostaAddressValidator: React.FC<BostaAddressValidatorProps> = ({
  selectedCity = '',
  selectedDistrictId = '',
  selectedGovernorate = '',
  selectedDistrictLabel = '',
  customerAddress = '',
  inlineMode = false,
  bostaConfig,
  onSelectAddress,
  className = '',
}) => {
  const [cities, setCities] = useState<BostaCity[]>([]);
  const [districts, setDistricts] = useState<BostaDistrict[]>(COMPREHENSIVE_EGYPTIAN_DISTRICTS);
  const [hasLiveDistricts, setHasLiveDistricts] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [activeDistrictId, setActiveDistrictId] = useState<string>(selectedDistrictId);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  // Full Bosta "اختار المنطقة" modal state
  const [isCatalogOpen, setIsCatalogOpen] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogFilter, setCatalogFilter] = useState<'all' | 'available' | 'restricted'>('all');
  const [expandedGovs, setExpandedGovs] = useState<Record<string, boolean>>({});

  const containerRef = useRef<HTMLDivElement | null>(null);
  const catalogInputRef = useRef<HTMLInputElement | null>(null);
  const lastAutoMatchedKeyRef = useRef<string>('');

  useEffect(() => {
    setActiveDistrictId(selectedDistrictId || '');
  }, [selectedDistrictId]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Close modal on Escape
  useEffect(() => {
    if (!isCatalogOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsCatalogOpen(false);
    };
    window.addEventListener('keydown', onKey);
    const focusTimer = window.setTimeout(() => catalogInputRef.current?.focus(), 60);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(focusTimer);
    };
  }, [isCatalogOpen]);

  // Fetch Cities & Districts from Bosta API
  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);

    Promise.all([bostaService.getCities(), bostaService.getDistricts()])
      .then(([cityRes, districtRes]) => {
        if (!isMounted) return;
        if (cityRes.success && Array.isArray(cityRes.list) && cityRes.list.length > 0) {
          setCities(cityRes.list);
        }
        if (districtRes.success && Array.isArray(districtRes.data) && districtRes.data.length > 0) {
          setDistricts(districtRes.data);
          setHasLiveDistricts(true);
        }
      })
      .catch((err) => console.error('[BOSTA-ADDRESS-VALIDATOR-ERROR]', err))
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const citiesById = useMemo(() => {
    const map = new Map<string, BostaCity>();
    cities.forEach((c: any) => {
      const cid = c._id || c.id;
      if (cid) map.set(String(cid), c);
    });
    return map;
  }, [cities]);

  const resolveCityNamesForDistrict = (d: any) => {
    const matchedCity: any = d.cityId ? citiesById.get(String(d.cityId)) : undefined;
    const resolvedCityAr = String(
      d.cityOtherName ||
        d.cityNameAr ||
        matchedCity?.nameOther ||
        matchedCity?.nameAr ||
        d.cityName ||
        matchedCity?.name ||
        d.zoneNameAr ||
        ''
    ).trim();
    const resolvedCityEn = String(d.cityName || matchedCity?.name || d.zoneName || '').trim();
    return { resolvedCityAr, resolvedCityEn };
  };

  const coverageMatcher = useMemo(
    () => createBostaOutOfCoverageMatcher(bostaConfig),
    [bostaConfig]
  );

  // Pre-compute lightweight district metadata (zero heavy matching on mount!)
  const enrichedDistricts = useMemo(() => {
    return (districts as any[]).map((d) => {
      const { resolvedCityAr, resolvedCityEn } = resolveCityNamesForDistrict(d);
      const rowLabel = formatBostaRowLabel(d);
      const distNameAr = String(d.districtNameAr || d.districtOtherName || d.nameAr || d.districtName || d.name || '').trim();
      const zoneNameAr = String(d.zoneNameAr || d.zoneOtherName || d.zoneName || '').trim();
      const isBostaUnavailable = d.dropOffAvailability === false;
      return {
        dist: d,
        id: String(d.districtId || d._id || ''),
        resolvedCityAr: resolvedCityAr || 'أخرى',
        resolvedCityEn,
        rowLabel,
        distNameAr,
        zoneNameAr,
        normRow: normalizeArabic(rowLabel),
        normDist: normalizeArabic(distNameAr),
        normZone: normalizeArabic(zoneNameAr),
        normCityAr: normalizeArabic(resolvedCityAr),
        normCityEn: normalizeArabic(resolvedCityEn),
        normDistEn: normalizeArabic(d.districtName || d.name || ''),
        isBostaUnavailable,
        isOutOfCoverage: isBostaUnavailable,
      };
    });
  }, [districts, citiesById]);

  const checkItemOutOfCoverage = (item: (typeof enrichedDistricts)[number]): boolean => {
    if (item.isBostaUnavailable) return true;
    return coverageMatcher.hasMatch({
      governorate: item.resolvedCityAr,
      city: item.distNameAr,
      shippingArea: item.zoneNameAr || item.resolvedCityAr,
    });
  };

  // Smart background auto-match when user picks Governorate + City manually
  useEffect(() => {
    if (!hasLiveDistricts) return;
    if (selectedDistrictId && isRealBostaId(selectedDistrictId)) return;
    const govNorm = normalizeArabic(selectedGovernorate || selectedCity || '');
    const cityNorm = normalizeArabic(selectedDistrictLabel || '');
    if (!cityNorm || cityNorm.length < 2) return;

    const matchKey = `${govNorm}::${cityNorm}`;
    if (lastAutoMatchedKeyRef.current === matchKey) return;

    let best: (typeof enrichedDistricts)[number] | null = null;
    let bestScore = 0;

    for (const item of enrichedDistricts) {
      if (!isRealBostaId(item.id)) continue;
      const govMatches =
        !govNorm ||
        item.normCityAr.includes(govNorm) ||
        govNorm.includes(item.normCityAr) ||
        item.normZone.includes(govNorm) ||
        item.normCityEn.includes(govNorm);
      if (!govMatches) continue;

      let score = 0;
      if (item.normDist === cityNorm || item.normRow === cityNorm) score = 100;
      else if (item.normDist.startsWith(cityNorm) || cityNorm.startsWith(item.normDist)) score = 75;
      else if (item.normDist.includes(cityNorm) || cityNorm.includes(item.normDist)) score = 55;

      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }

    if (best && bestScore >= 75) {
      lastAutoMatchedKeyRef.current = matchKey;
      const d = best.dist;
      const districtId = isRealBostaId(d.districtId || d._id) ? d.districtId || d._id : '';
      const zoneId = isRealBostaId(d.zoneId) ? d.zoneId : '';
      const cityId = isRealBostaId(d.cityId) ? d.cityId : '';
      if (districtId) {
        setActiveDistrictId(districtId);
        onSelectAddress({
          cityId,
          cityNameAr: best.resolvedCityAr,
          cityName: best.resolvedCityEn,
          zoneId,
          zoneNameAr: best.zoneNameAr || best.resolvedCityAr,
          zoneName: d.zoneName || '',
          districtId,
          districtNameAr: best.distNameAr,
          districtName: d.districtName || d.name || '',
          isAutoMatch: true,
          dropOffAvailability: d.dropOffAvailability,
        });
      }
    }
  }, [hasLiveDistricts, selectedDistrictId, selectedGovernorate, selectedCity, selectedDistrictLabel, enrichedDistricts]);

  // Quick inline dropdown search results
  const filteredDistricts = useMemo(() => {
    const rawQ = searchQuery.trim();
    const govNorm = normalizeArabic(selectedGovernorate || selectedCity || '');
    if (!rawQ && !govNorm) return [];

    const qNorm = normalizeArabic(rawQ);
    const scored: Array<{ item: (typeof enrichedDistricts)[number]; score: number }> = [];

    for (const item of enrichedDistricts) {
      const inSelectedGov = Boolean(
        govNorm &&
          (item.normCityAr.includes(govNorm) ||
            govNorm.includes(item.normCityAr) ||
            item.normZone.includes(govNorm))
      );

      if (!qNorm) {
        if (inSelectedGov) scored.push({ item, score: 50 });
        continue;
      }

      let score = 0;
      if (item.normDist === qNorm || item.normRow === qNorm || item.normDistEn === qNorm) score = 100;
      else if (item.normDist.startsWith(qNorm) || item.normRow.startsWith(qNorm) || item.normDistEn.startsWith(qNorm)) score = 80;
      else if (item.normDist.includes(qNorm) || item.normRow.includes(qNorm) || item.normDistEn.includes(qNorm)) score = 60;
      else if (item.normZone.startsWith(qNorm) || item.normCityAr.startsWith(qNorm)) score = 45;
      else if (item.normZone.includes(qNorm) || item.normCityAr.includes(qNorm) || item.normCityEn.includes(qNorm)) score = 30;

      if (score > 0) {
        if (inSelectedGov) score += 15;
        scored.push({ item, score });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 50);
  }, [enrichedDistricts, searchQuery, selectedGovernorate, selectedCity]);

  // Smart suggestions inside the Bosta "اختار المنطقة" modal (computed only when modal is open)
  const catalogSuggestions = useMemo(() => {
    if (!isCatalogOpen) return [];
    const addrNorm = normalizeArabic(customerAddress || '');
    const govNorm = normalizeArabic(selectedGovernorate || selectedCity || '');
    const cityNorm = normalizeArabic(selectedDistrictLabel || '');
    const tokens = addrNorm
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !['بجوار', 'شارع', 'عماره', 'عمارة', 'الدور', 'شقه', 'شقة', 'امام', 'خلف', 'مسجد'].includes(t));

    const scored: Array<{ item: (typeof enrichedDistricts)[number]; score: number }> = [];
    for (const item of enrichedDistricts) {
      let score = 0;
      if (govNorm && (item.normCityAr.includes(govNorm) || govNorm.includes(item.normCityAr))) {
        score += 20;
      }
      if (cityNorm && (item.normDist.includes(cityNorm) || cityNorm.includes(item.normDist))) {
        score += 45;
      }
      for (const tok of tokens) {
        if (item.normDist.includes(tok)) score += 35;
        else if (item.normZone.includes(tok)) score += 20;
        else if (item.normCityAr.includes(tok)) score += 10;
      }
      if (score >= 35) {
        scored.push({ item, score });
      }
    }

    if (scored.length > 0) {
      scored.sort((a, b) => b.score - a.score);
      return scored.slice(0, 6).map((s) => s.item);
    }

    // Fallback popular hubs if nothing typed yet
    const fallbackNames = ['مدينه نصر', 'التجمع الخامس', 'المعادي', '6 اكتوبر', 'سموحه', 'مركز اسوان'];
    const fallback: Array<(typeof enrichedDistricts)[number]> = [];
    for (const target of fallbackNames) {
      const found = enrichedDistricts.find((it) => it.normDist === target || it.normZone === target);
      if (found) fallback.push(found);
    }
    return fallback.slice(0, 6);
  }, [isCatalogOpen, enrichedDistricts, customerAddress, selectedGovernorate, selectedCity, selectedDistrictLabel]);

  // Grouped Governorate Accordions for the full Bosta "اختار المنطقة" modal (computed only when modal is open)
  const groupedCatalog = useMemo(() => {
    if (!isCatalogOpen) return [];
    const qNorm = normalizeArabic(catalogSearch.trim());
    const map = new Map<
      string,
      {
        governorate: string;
        items: Array<(typeof enrichedDistricts)[number]>;
        restrictedCount: number;
      }
    >();

    for (const item of enrichedDistricts) {
      const itemOut = checkItemOutOfCoverage(item);
      if (catalogFilter === 'available' && itemOut) continue;
      if (catalogFilter === 'restricted' && !itemOut) continue;

      if (qNorm) {
        const matches =
          item.normRow.includes(qNorm) ||
          item.normDist.includes(qNorm) ||
          item.normZone.includes(qNorm) ||
          item.normCityAr.includes(qNorm) ||
          item.normCityEn.includes(qNorm) ||
          item.normDistEn.includes(qNorm);
        if (!matches) continue;
      }

      const govKey = item.resolvedCityAr;
      let group = map.get(govKey);
      if (!group) {
        group = { governorate: govKey, items: [], restrictedCount: 0 };
        map.set(govKey, group);
      }
      group.items.push(itemOut !== item.isOutOfCoverage ? { ...item, isOutOfCoverage: itemOut } : item);
      if (itemOut) group.restrictedCount += 1;
    }

    const groups = Array.from(map.values()).sort((a, b) =>
      a.governorate.localeCompare(b.governorate, 'ar')
    );
    groups.forEach((g) => {
      g.items.sort((a, b) => a.rowLabel.localeCompare(b.rowLabel, 'ar'));
    });
    return groups;
  }, [isCatalogOpen, enrichedDistricts, catalogSearch, catalogFilter]);

  // Auto-expand currently selected governorate when opening the catalog modal
  const openCatalogModal = () => {
    const govNorm = normalizeArabic(selectedGovernorate || selectedCity || '');
    if (govNorm) {
      const matchingItem = enrichedDistricts.find(
        (it) => it.normCityAr.includes(govNorm) || govNorm.includes(it.normCityAr)
      );
      if (matchingItem) {
        setExpandedGovs({ [matchingItem.resolvedCityAr]: true });
      }
    } else if (enrichedDistricts.length > 0 && Object.keys(expandedGovs).length === 0) {
      setExpandedGovs({ [enrichedDistricts[0].resolvedCityAr]: true });
    }
    setIsDropdownOpen(false);
    setIsCatalogOpen(true);
  };

  const handleSelectDistrictItem = (item: (typeof enrichedDistricts)[number]) => {
    const dist = item.dist;
    const districtId = isRealBostaId(dist.districtId || dist._id) ? dist.districtId || dist._id : '';
    const zoneId = isRealBostaId(dist.zoneId) ? dist.zoneId : '';
    const cityId = isRealBostaId(dist.cityId) ? dist.cityId : '';
    setActiveDistrictId(districtId || dist.districtId || dist._id || '');

    onSelectAddress({
      cityId,
      cityNameAr: item.resolvedCityAr,
      cityName: item.resolvedCityEn,
      zoneId,
      zoneNameAr: item.zoneNameAr || item.resolvedCityAr,
      zoneName: dist.zoneName || '',
      districtId,
      districtNameAr: item.rowLabel,
      districtName: dist.districtName || dist.name || item.distNameAr,
      formattedAddress: [item.rowLabel, item.resolvedCityAr].filter(Boolean).join(' - '),
      isAutoMatch: false,
      dropOffAvailability: dist.dropOffAvailability,
    });

    setSearchQuery('');
    setIsDropdownOpen(false);
    setIsCatalogOpen(false);
  };

  const totalAreasCount = enrichedDistricts.length;
  const totalRestrictedCount = useMemo(
    () => enrichedDistricts.filter((it) => it.isOutOfCoverage).length,
    [enrichedDistricts]
  );

  const isMatched = Boolean(activeDistrictId);

  const renderCatalogModal = () => {
    if (!isCatalogOpen) return null;
    const isSearching = catalogSearch.trim().length > 0;

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-xs"
        dir="rtl"
        onClick={() => setIsCatalogOpen(false)}
      >
        <div
          className="w-full max-w-xl max-h-[86vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                اختار المنطقة
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {totalAreasCount.toLocaleString('ar-EG')} منطقة رسمية من بوسطة · {totalRestrictedCount.toLocaleString('ar-EG')} خارج التغطية
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsCatalogOpen(false)}
              aria-label="إغلاق"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          {/* Search & Filter Controls */}
          <div className="px-5 pt-4 pb-3 space-y-3 border-b border-slate-100 dark:border-slate-800/80">
            <div className="relative">
              <Search
                size={16}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                ref={catalogInputRef}
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder='اكتب منطقتك "مدينة نصر" أو "كوم امبو" أو اسم القرية...'
                className="w-full pr-10 pl-9 py-2.5 text-sm font-bold bg-white dark:bg-slate-950 border-2 border-teal-400/80 dark:border-teal-600/80 rounded-full text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:ring-4 focus:ring-teal-500/15 transition-all"
              />
              {catalogSearch && (
                <button
                  type="button"
                  onClick={() => setCatalogSearch('')}
                  className="absolute left-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Segmented Coverage Filter */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setCatalogFilter('all')}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    catalogFilter === 'all'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  الكل
                </button>
                <button
                  type="button"
                  onClick={() => setCatalogFilter('available')}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    catalogFilter === 'available'
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  المتاحة للتوصيل
                </button>
                <button
                  type="button"
                  onClick={() => setCatalogFilter('restricted')}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    catalogFilter === 'restricted'
                      ? 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  خارج التغطية ({totalRestrictedCount})
                </button>
              </div>
              {isLoading && (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <RefreshCw size={12} className="animate-spin" />
                  <span>جاري التحديث...</span>
                </span>
              )}
            </div>

            {/* Smart Suggestions Strip (like Bosta "اقتراحات") */}
            {catalogSuggestions.length > 0 && !isSearching && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-teal-600 dark:text-teal-400">
                  <Sparkles size={13} />
                  <span>اقتراحات</span>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-1 custom-scrollbar">
                  {catalogSuggestions.map((sug) => (
                    <button
                      key={`sug_${sug.id}`}
                      type="button"
                      onClick={() => handleSelectDistrictItem(sug)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border border-dashed whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        sug.isOutOfCoverage
                          ? 'border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 bg-rose-50/60 dark:bg-rose-950/30 hover:bg-rose-100'
                          : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 bg-slate-50/70 dark:bg-slate-800/60 hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300'
                      }`}
                    >
                      + {sug.rowLabel}، {sug.resolvedCityAr}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Accordion List of All Bosta Governorates -> Areas */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-200/80 dark:divide-slate-800 custom-scrollbar">
            {groupedCatalog.length === 0 ? (
              <div className="py-12 px-6 text-center space-y-1.5">
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  لا توجد مناطق مطابقة للبحث «{catalogSearch}»
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  جرّب البحث باسم المركز أو المحافظة أو بدّل الفلتر إلى «الكل»
                </p>
              </div>
            ) : (
              groupedCatalog.map((group) => {
                const isOpen = isSearching ? true : Boolean(expandedGovs[group.governorate]);
                return (
                  <div key={group.governorate}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedGovs((prev) => ({
                          ...prev,
                          [group.governorate]: !prev[group.governorate],
                        }))
                      }
                      className="w-full px-5 py-3.5 bg-slate-50/90 dark:bg-slate-800/60 hover:bg-slate-100/90 dark:hover:bg-slate-800 flex items-center justify-between text-right transition-colors cursor-pointer sticky top-0 z-10"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="text-sm font-black text-slate-900 dark:text-white">
                          {group.governorate}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          ({group.items.length}
                          {group.restrictedCount > 0 ? ` · ${group.restrictedCount} محظورة` : ''})
                        </span>
                      </div>
                      {isOpen ? (
                        <ChevronDown size={16} className="text-slate-500" />
                      ) : (
                        <ChevronLeft size={16} className="text-slate-500" />
                      )}
                    </button>

                    {isOpen && (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800/70 bg-white dark:bg-slate-900">
                        {group.items.map((item, idx) => {
                          const isSelected = activeDistrictId === item.id;
                          return (
                            <button
                              key={`${item.id}_${idx}`}
                              type="button"
                              onClick={() => handleSelectDistrictItem(item)}
                              className={`w-full px-5 py-3 text-right text-sm flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                                isSelected
                                  ? item.isOutOfCoverage
                                    ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-100 font-black'
                                    : 'bg-teal-50/90 dark:bg-teal-950/40 text-teal-900 dark:text-teal-100 font-black'
                                  : item.isOutOfCoverage
                                    ? 'hover:bg-rose-50/70 dark:hover:bg-rose-950/30 text-rose-900 dark:text-rose-200'
                                    : 'hover:bg-teal-50/50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              <span className="font-semibold truncate">{item.rowLabel}</span>
                              <div className="flex items-center gap-2 shrink-0 text-xs">
                                {item.isOutOfCoverage ? (
                                  <span className="inline-flex items-center gap-1 font-black text-rose-600 dark:text-rose-400">
                                    <AlertTriangle size={12} />
                                    <span>{item.isBostaUnavailable ? 'غير متاح ببوسطة' : 'خارج التغطية'}</span>
                                  </span>
                                ) : (
                                  <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                                    متاح للتوصيل
                                  </span>
                                )}
                                {isSelected && <Check size={15} className="text-teal-600 dark:text-teal-400" />}
                              </div>
                            </button>
                          );
                        })}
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
  };

  if (inlineMode) {
    return (
      <div ref={containerRef} className={`space-y-2 relative ${className}`} dir="rtl">
        <div className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center justify-between gap-2 whitespace-nowrap">
          <label className="flex items-center gap-1.5 whitespace-nowrap">
            <span
              className={`p-1.5 rounded-lg shrink-0 ${
                isMatched
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                  : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
              }`}
            >
              {isMatched ? <CheckCircle2 size={14} /> : <Search size={14} />}
            </span>
            <span>مناطق بوسطة</span>
          </label>
          <button
            type="button"
            onClick={openCatalogModal}
            className="inline-flex items-center gap-1 text-[11px] font-black text-teal-700 dark:text-teal-300 hover:underline cursor-pointer whitespace-nowrap shrink-0"
          >
            <ListTree size={12} />
            <span>القائمة ({totalAreasCount.toLocaleString('ar-EG')})</span>
          </button>
        </div>

        <div className="relative">
          <Search
            size={15}
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <input
            type="text"
            value={searchQuery}
            onFocus={() => setIsDropdownOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setIsDropdownOpen(false);
            }}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setIsDropdownOpen(true);
            }}
            placeholder={
              isMatched && selectedDistrictLabel
                ? `مطابق: ${selectedDistrictLabel} (اكتب للتغيير...)`
                : 'اكتب منطقتك أو اضغط «اختار من القائمة»...'
            }
            className={`w-full pr-10 pl-10 py-3.5 rounded-2xl text-sm font-bold outline-none transition-all border-2 ${
              isMatched
                ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300/90 dark:border-emerald-700/70 text-slate-900 dark:text-white placeholder:text-emerald-700/80 dark:placeholder:text-emerald-300/80 focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10'
                : 'bg-slate-50/80 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700/80 text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10'
            }`}
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute left-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X size={14} />
            </button>
          ) : (
            <button
              type="button"
              onClick={openCatalogModal}
              title="فتح قائمة كل مناطق بوسطة بالمحافظات"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-xl text-teal-600 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/50 transition-colors cursor-pointer"
            >
              <ListTree size={16} />
            </button>
          )}
        </div>

        {/* Floating Dropdown Results */}
        {isDropdownOpen && (searchQuery.trim().length > 0 || filteredDistricts.length > 0) && (
          <div className="absolute left-0 right-0 top-full mt-1.5 z-40 p-2 bg-white dark:bg-slate-900 border-2 border-indigo-200/90 dark:border-indigo-800/80 rounded-2xl shadow-2xl max-h-72 overflow-y-auto space-y-1 custom-scrollbar">
            <div className="px-2.5 py-1.5 text-[11px] font-bold text-slate-500 flex items-center justify-between border-b border-slate-100 dark:border-slate-800 mb-1">
              <span>
                {searchQuery.trim()
                  ? `نتائج بوسطة (${filteredDistricts.length})`
                  : `مناطق بوسطة في ${selectedGovernorate || selectedCity}`}
              </span>
              <button
                type="button"
                onClick={openCatalogModal}
                className="text-teal-700 dark:text-teal-400 font-black hover:underline cursor-pointer"
              >
                عرض كل المحافظات ←
              </button>
            </div>
            {filteredDistricts.length === 0 ? (
              <div className="text-center py-4 space-y-2">
                <p className="text-xs text-slate-400 font-bold">
                  لا توجد مناطق مطابقة لـ «{searchQuery}»
                </p>
                <button
                  type="button"
                  onClick={openCatalogModal}
                  className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-black cursor-pointer"
                >
                  تصفح كل مناطق بوسطة بالمحافظات
                </button>
              </div>
            ) : (
              filteredDistricts.map(({ item }, idx) => {
                const isSelected = activeDistrictId === item.id;
                const itemOut = checkItemOutOfCoverage(item);
                return (
                  <button
                    key={`${item.id}_${idx}`}
                    type="button"
                    onClick={() => handleSelectDistrictItem(item)}
                    className={`w-full text-right px-3 py-2 text-xs rounded-xl transition-all flex items-center justify-between gap-2 cursor-pointer ${
                      isSelected
                        ? itemOut
                          ? 'bg-rose-600 text-white font-black shadow-xs'
                          : 'bg-teal-600 text-white font-black shadow-xs'
                        : itemOut
                          ? 'bg-rose-50/80 dark:bg-rose-950/35 hover:bg-rose-100/80 dark:hover:bg-rose-950/60 text-rose-900 dark:text-rose-100 border border-rose-200/80 dark:border-rose-800/60'
                          : 'bg-slate-50/70 dark:bg-slate-800/70 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <span className="font-bold truncate">{item.rowLabel}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {itemOut && (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                            isSelected ? 'bg-white/25 text-white' : 'bg-rose-600 text-white'
                          }`}
                        >
                          <AlertTriangle size={10} />
                          <span>{item.isBostaUnavailable ? 'غير متاح ببوسطة' : 'خارج التغطية'}</span>
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-bold ${
                          isSelected ? 'text-white/90' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {item.resolvedCityAr}
                      </span>
                      {isSelected && <Check size={13} />}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}

        {renderCatalogModal()}
      </div>
    );
  }

  // Standard standalone mode
  return (
    <div
      className={`p-4 sm:p-5 bg-slate-50/90 dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/80 text-right space-y-3.5 ${className}`}
      dir="rtl"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2.5 text-slate-900 dark:text-white font-black text-xs">
          <div className="w-7 h-7 rounded-xl bg-teal-100 dark:bg-teal-950/80 flex items-center justify-center text-teal-700 dark:text-teal-300">
            <MapPin size={15} />
          </div>
          <span>مناطق بوسطة المعتمدة ({totalAreasCount.toLocaleString('ar-EG')} منطقة)</span>
        </div>
        <button
          type="button"
          onClick={openCatalogModal}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-black transition-colors cursor-pointer"
        >
          <ListTree size={13} />
          <span>اختار المنطقة بالمحافظات</span>
        </button>
      </div>

      <div className="relative">
        <Search size={14} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder='ابحث عن اسم المنطقة أو الحي (مثال: مدينة نصر، كوم امبو)...'
          className="w-full pr-10 pl-3 py-2.5 text-xs bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-teal-500 focus:ring-4 focus:ring-teal-500/10 font-bold dark:text-white transition-all"
        />
      </div>

      <div className="max-h-48 overflow-y-auto space-y-1.5 custom-scrollbar pr-1">
        {filteredDistricts.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-3 font-medium">
            {searchQuery.trim()
              ? 'لا توجد مناطق مطابقة للبحث'
              : 'اكتب اسم المنطقة أو اضغط «اختار المنطقة بالمحافظات» لتصفح كل مناطق بوسطة'}
          </p>
        ) : (
          filteredDistricts.map(({ item }, idx) => {
            const isSelected = activeDistrictId === item.id;
            return (
              <button
                key={`${item.id}_${idx}`}
                type="button"
                onClick={() => handleSelectDistrictItem(item)}
                className={`w-full text-right p-2.5 text-xs rounded-xl transition-all flex items-center justify-between gap-2 cursor-pointer ${
                  isSelected
                    ? item.isOutOfCoverage
                      ? 'bg-rose-600 text-white font-black'
                      : 'bg-teal-600 text-white font-black'
                    : item.isOutOfCoverage
                      ? 'bg-rose-50/90 dark:bg-rose-950/35 hover:bg-rose-100/90 dark:hover:bg-rose-950/60 text-rose-900 dark:text-rose-100 border border-rose-200 dark:border-rose-800/70'
                      : 'bg-white dark:bg-slate-900/80 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-bold truncate">{item.rowLabel}</span>
                  <span className="text-[10px] opacity-75 shrink-0">· {item.resolvedCityAr}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {item.isOutOfCoverage && (
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                        isSelected ? 'bg-white/25 text-white' : 'bg-rose-600 text-white'
                      }`}
                    >
                      <AlertTriangle size={10} />
                      <span>{item.isBostaUnavailable ? 'غير متاح ببوسطة' : 'خارج التغطية'}</span>
                    </span>
                  )}
                  {isSelected && <Check size={14} />}
                </div>
              </button>
            );
          })
        )}
      </div>

      {activeDistrictId && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 rounded-xl flex items-center gap-2 text-emerald-800 dark:text-emerald-300 text-xs font-black">
          <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>تم توثيق المنطقة المعتمدة لدى بوسطة بنجاح للتوصيل الدقيق.</span>
        </div>
      )}

      {renderCatalogModal()}
    </div>
  );
};

export default BostaAddressValidator;
